import { normalizePath, TFile, TFolder, Vault } from 'obsidian';
import {
	parseTimeEntryDocument,
	parseTimeEntryFile,
	stringifyTimeEntryFile,
	TimeEntry,
	validateTimeEntryDate,
} from './time-entry';

export const DEFAULT_ENTRY_FOLDER = 'CONTROL Time';

export interface TimeEntryTemplate {
	name: string;
	date: string;
	entries: TimeEntry[];
}

export class TimeEntryStore {
	private folderPath: string;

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
		return normalizedPath;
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

	async writeDay(date: string, entries: TimeEntry[]): Promise<void> {
		const path = this.getFilePath(date);
		const content = stringifyTimeEntryFile(date, entries);
		await this.ensureFolder();

		const existing = this.vault.getAbstractFileByPath(path);
		if (existing instanceof TFile) {
			await this.vault.process(existing, () => content);
			return;
		}
		if (existing) {
			throw new Error(`A folder already exists at ${path}.`);
		}
		await this.vault.create(path, content);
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
