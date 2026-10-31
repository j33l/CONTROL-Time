import { normalizePath, TFile, TFolder, Vault } from 'obsidian';
import {
	parseTimeEntryFile,
	stringifyTimeEntryFile,
	TimeEntry,
	validateTimeEntryDate,
} from './time-entry';

export const DEFAULT_ENTRY_FOLDER = 'CONTROL Time';

export class TimeEntryStore {
	private readonly folderPath: string;

	constructor(
		private readonly vault: Vault,
		folderPath = DEFAULT_ENTRY_FOLDER,
	) {
		this.folderPath = normalizePath(folderPath);
		if (!this.folderPath || this.folderPath.startsWith('/') || this.folderPath.split('/').includes('..')) {
			throw new Error('The time-entry folder must be a path inside the vault.');
		}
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
			const message = error instanceof Error ? error.message : String(error);
			throw new Error(`Unable to read time entries from ${path}: ${message}`);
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

	getFilePath(date: string): string {
		validateTimeEntryDate(date);
		return normalizePath(`${this.folderPath}/${date}_CT.md`);
	}

	private async ensureFolder(): Promise<void> {
		let currentPath = '';
		for (const segment of this.folderPath.split('/')) {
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