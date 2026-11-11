import { normalizePath, TFile, TFolder, Vault } from 'obsidian';
import {
	parseTimeEntryDocument,
	parseTimeEntryFile,
	stringifyTimeEntryFile,
	TimeEntry,
	TimeEntrySuggestion,
	validateTimeEntryDate,
} from './time-entry';

export const DEFAULT_ENTRY_FOLDER = 'CONTROL Time';
const SUGGESTION_HISTORY_DAYS = 90;

export interface TimeEntryTemplate {
	name: string;
	date: string;
	entries: TimeEntry[];
}

export class TimeEntryStore {
	private folderPath: string;
	private suggestionIndex:
		| { endDate: string; suggestions: TimeEntrySuggestion[] }
		| undefined;
	private suggestionIndexPromise:
		| {
				endDate: string;
				promise: Promise<TimeEntrySuggestion[]>;
		  }
		| undefined;
	private suggestionIndexGeneration = 0;

	constructor(
		private readonly vault: Vault,
		folderPath = DEFAULT_ENTRY_FOLDER
	) {
		this.folderPath = normalizeEntryFolder(folderPath);
	}

	setFolderPath(folderPath: string): string {
		const normalizedPath = normalizeEntryFolder(folderPath);
		let currentPath = '';
		for (const segment of normalizedPath.split('/')) {
			currentPath = currentPath ? `${currentPath}/${segment}` : segment;
			const existing = this.vault.getAbstractFileByPath(currentPath);
			if (existing && !(existing instanceof TFolder)) {
				throw new Error(`A file already exists at ${currentPath}.`);
			}
		}
		this.folderPath = normalizedPath;
		this.invalidateRecentSuggestions();
		return normalizedPath;
	}

	getRecentSuggestions(endDate: string): Promise<TimeEntrySuggestion[]> {
		validateTimeEntryDate(endDate);
		if (this.suggestionIndex?.endDate === endDate) {
			return Promise.resolve(this.suggestionIndex.suggestions);
		}
		if (this.suggestionIndexPromise?.endDate === endDate) {
			return this.suggestionIndexPromise.promise;
		}

		const generation = this.suggestionIndexGeneration;
		let promise: Promise<TimeEntrySuggestion[]>;
		promise = this.buildRecentSuggestions(endDate)
			.then((suggestions) => {
				if (generation !== this.suggestionIndexGeneration) {
					return this.getRecentSuggestions(endDate);
				}
				this.suggestionIndex = { endDate, suggestions };
				return suggestions;
			})
			.finally(() => {
				if (this.suggestionIndexPromise?.promise === promise) {
					this.suggestionIndexPromise = undefined;
				}
			});
		this.suggestionIndexPromise = { endDate, promise };
		return promise;
	}

	invalidateRecentSuggestionsForPath(path: string): void {
		const prefix = `${this.folderPath}/`;
		if (
			!path.startsWith(prefix) ||
			!/^\d{4}-\d{2}-\d{2}_CT\.md$/.test(path.slice(prefix.length))
		) {
			return;
		}
		this.invalidateRecentSuggestions();
	}

	async readDay(date: string): Promise<TimeEntry[]> {
		const path = this.getFilePath(date);
		const file = this.vault.getAbstractFileByPath(path);
		if (!file) {
			return [];
		}
		if (!(file instanceof TFile)) {
			throw new Error(`A folder already exists at ${path}.`);
		}

		try {
			return parseTimeEntryFile(await this.vault.read(file), date);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			throw new Error(
				`Unable to read time entries from ${path}: ${message}`
			);
		}
	}

	async getCategoryDurationForWeek(
		categoryName: string,
		date: string
	): Promise<number> {
		validateTimeEntryDate(date);
		const weekStart = new Date(`${date}T12:00:00`);
		weekStart.setDate(
			weekStart.getDate() - ((weekStart.getDay() + 6) % 7)
		);
		const entriesByDay = await Promise.all(
			Array.from({ length: 7 }, (_, offset) => {
				const day = new Date(weekStart);
				day.setDate(day.getDate() + offset);
				const dayDate = `${day.getFullYear()}-${String(
					day.getMonth() + 1
				).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
				return this.readDay(dayDate);
			})
		);
		return entriesByDay.flat().reduce(
			(total, entry) =>
				entry.category === categoryName
					? total +
					  Date.parse(entry.endUtc) -
					  Date.parse(entry.startUtc)
					: total,
			0
		);
	}

	async writeDay(date: string, entries: TimeEntry[]): Promise<void> {
		const path = this.getFilePath(date);
		const content = stringifyTimeEntryFile(date, entries);
		await this.ensureFolder();

		const existing = this.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			await this.vault.process(existing, () => content);
			this.invalidateRecentSuggestionsForPath(path);
			return;
		}
		if (existing) {
			throw new Error(`A folder already exists at ${path}.`);
		}
		await this.vault.create(path, content);
		this.invalidateRecentSuggestionsForPath(path);
	}

	private async buildRecentSuggestions(
		endDate: string
	): Promise<TimeEntrySuggestion[]> {
		const endTimestamp = Date.parse(`${endDate}T00:00:00.000Z`);
		const dates = Array.from(
			{ length: SUGGESTION_HISTORY_DAYS },
			(_, index) =>
				new Date(endTimestamp - index * 24 * 60 * 60 * 1000)
					.toISOString()
					.slice(0, 10)
		);
		const entriesByDate: TimeEntry[][] = Array.from(
			{ length: dates.length },
			() => []
		);
		const workerCount = Math.min(8, dates.length);
		await Promise.all(
			Array.from({ length: workerCount }, async (_, workerIndex) => {
				for (
					let dateIndex = workerIndex;
					dateIndex < dates.length;
					dateIndex += workerCount
				) {
					const date = dates[dateIndex];
					if (!date) {
						continue;
					}
					try {
						entriesByDate[dateIndex] = await this.readDay(date);
					} catch {
						entriesByDate[dateIndex] = [];
					}
				}
			})
		);
		const suggestions = new Map<string, TimeEntrySuggestion>();
		for (const entries of entriesByDate) {
			for (const entry of entries) {
				const durationMinutes = Math.round(
					(Date.parse(entry.endUtc) - Date.parse(entry.startUtc)) /
						60000
				);
				if (durationMinutes < 1) {
					continue;
				}
				const key = `${entry.name
					.trim()
					.toLocaleLowerCase()}\u0000${entry.category
					.trim()
					.toLocaleLowerCase()}`;
				if (!suggestions.has(key)) {
					suggestions.set(key, {
						name: entry.name,
						category: entry.category,
						durationMinutes,
					});
				}
			}
		}
		return [...suggestions.values()];
	}

	private invalidateRecentSuggestions(): void {
		this.suggestionIndexGeneration += 1;
		this.suggestionIndex = undefined;
		this.suggestionIndexPromise = undefined;
	}

	async writeTemplate(
		name: string,
		date: string,
		entries: TimeEntry[]
	): Promise<string> {
		const templateName = name.trim();
		if (
			!templateName ||
			templateName.includes('/') ||
			templateName.includes('\\')
		) {
			throw new Error('Enter a template name without path separators.');
		}
		const folderPath = normalizePath(`${this.folderPath}/_templates`);
		const path = normalizePath(`${folderPath}/${templateName}_CT.md`);
		const content = stringifyTimeEntryFile(date, entries);
		await this.ensureFolder(folderPath);
		if (this.vault.getAbstractFileByPath(path)) {
			throw new Error(
				`A template named "${templateName}" already exists.`
			);
		}
		await this.vault.create(path, content);
		return path;
	}

	async listTemplates(): Promise<TimeEntryTemplate[]> {
		const templateFolder = normalizePath(`${this.folderPath}/_templates`);
		const templatePrefix = `${templateFolder}/`;
		const files = this.vault
			.getMarkdownFiles()
			.filter(
				(file) =>
					file.path.startsWith(templatePrefix) &&
					file.basename.endsWith('_CT')
			);
		const templates = await Promise.all(
			files.map(async (file): Promise<TimeEntryTemplate> => {
				try {
					const parsed = parseTimeEntryDocument(
						await this.vault.read(file)
					);
					return {
						name: file.basename.slice(0, -3),
						date: parsed.date,
						entries: parsed.entries,
					};
				} catch (error) {
					const message =
						error instanceof Error ? error.message : String(error);
					throw new Error(
						`Unable to read template from ${file.path}: ${message}`
					);
				}
			})
		);
		return templates.sort((left, right) =>
			left.name.localeCompare(right.name)
		);
	}

	getFilePath(date: string): string {
		validateTimeEntryDate(date);
		return normalizePath(`${this.folderPath}/${date}_CT.md`);
	}

	private async ensureFolder(folderPath = this.folderPath): Promise<void> {
		let currentPath = '';
		for (const segment of folderPath.split('/')) {
			currentPath = currentPath ? `${currentPath}/${segment}` : segment;
			const existing = this.vault.getAbstractFileByPath(currentPath);
			if (existing instanceof TFolder) {
				continue;
			}
			if (existing) {
				throw new Error(`A file already exists at ${currentPath}.`);
			}
			await this.vault.createFolder(currentPath);
		}
	}
}

export function normalizeEntryFolder(folderPath: string): string {
	const normalizedPath = normalizePath(folderPath.trim());
	if (
		!normalizedPath ||
		normalizedPath.startsWith('/') ||
		normalizedPath.split('/').includes('..')
	) {
		throw new Error(
			'The time-entry folder must be a path inside the vault.'
		);
	}
	return normalizedPath;
}
