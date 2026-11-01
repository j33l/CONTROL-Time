import { App, Modal, Notice } from 'obsidian';
import {
	countClockifyCsvRows,
	ClockifyDateFormat,
	parseClockifyCsv,
} from './clockify-import';
import { TimeCategory } from './settings';
import { TimeEntryStore } from './time-entry-store';
import { TimeEntry } from './time-entry';

export class ClockifyImportModal extends Modal {
	private csvContent = '';
	private importedEntries: TimeEntry[] = [];
	private previewEl?: HTMLElement;
	private importButton?: HTMLButtonElement;
	private fileInput?: HTMLInputElement;
	private fileStatusEl?: HTMLElement;
	private timeZoneInput?: HTMLInputElement;
	private categoryInput?: HTMLSelectElement;
	private dateFormatInput?: HTMLSelectElement;
	private categoriesToCreate: string[] = [];

	constructor(
		app: App,
		private readonly store: TimeEntryStore,
		private readonly categories: TimeCategory[],
		private readonly defaultCategory: string,
		private readonly ensureCategories: (names: string[]) => Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('control-time-modal', 'control-time-clockify-modal');
		this.contentEl.empty();
		const form = this.contentEl.createDiv({ cls: 'control-time-clockify-form' });
		form.createEl('h2', { text: 'Import time entries' });

		const fileField = form.createEl('label', {
			cls: 'control-time-clockify-file-field',
		});
		fileField.createSpan({ text: 'Clockify CSV' });
		this.fileInput = fileField.createEl('input', {
			attr: { type: 'file', accept: '.csv,text/csv' },
		});
		this.fileStatusEl = fileField.createSpan({
			cls: 'control-time-clockify-file-status',
			text: 'No file selected',
		});
		this.fileInput.addEventListener('change', () => {
			void this.readSelectedFile();
		});

		const formatFields = form.createDiv({
			cls: 'control-time-clockify-format-fields',
		});
		const timeZoneField = formatFields.createEl('label');
		timeZoneField.createSpan({ text: 'Export time zone' });
		this.timeZoneInput = timeZoneField.createEl('input', {
			attr: { type: 'text', required: 'true' },
		});
		this.timeZoneInput.value =
			Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
		this.timeZoneInput.addEventListener('input', () => this.clearPreview());

		const dateFormatField = formatFields.createEl('label');
		dateFormatField.createSpan({ text: 'Date format' });
		this.dateFormatInput = dateFormatField.createEl('select');
		for (const [value, label] of [
			['auto', 'Automatic'],
			['mdy', 'Month/day/year'],
			['dmy', 'Day/month/year'],
		] as const) {
			this.dateFormatInput.createEl('option', {
				text: label,
				attr: { value },
			});
		}
		this.dateFormatInput.addEventListener('change', () => this.clearPreview());

		const categoryField = form.createEl('label', {
			cls: 'control-time-clockify-category-field',
		});
		categoryField.createSpan({ text: 'Fallback category' });
		this.categoryInput = categoryField.createEl('select');
		for (const category of this.categories) {
			const option = this.categoryInput.createEl('option', {
				text: category.name,
				attr: { value: category.name },
			});
			option.selected = category.name === this.defaultCategory;
		}
		this.categoryInput.addEventListener('change', () => this.clearPreview());

		this.previewEl = form.createDiv({
			cls: 'control-time-clockify-preview is-empty',
			attr: { role: 'status', 'aria-live': 'polite' },
		});
		const actions = form.createDiv({ cls: 'control-time-clockify-actions' });
		const cancelButton = actions.createEl('button', {
			text: 'Cancel',
			attr: { type: 'button' },
		});
		cancelButton.addEventListener('click', () => this.close());
		const previewButton = actions.createEl('button', {
			text: 'Preview import',
			attr: { type: 'button' },
		});
		previewButton.addEventListener('click', () => this.previewImport());
		this.importButton = actions.createEl('button', {
			text: 'Import entries',
			cls: 'mod-cta',
			attr: { type: 'button' },
		});
		this.importButton.disabled = true;
		this.importButton.addEventListener('click', () => {
			void this.importEntries();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async readSelectedFile(): Promise<void> {
		this.clearPreview();
		this.csvContent = '';
		const file = this.fileInput?.files?.[0];
		if (!file) {
			this.fileStatusEl?.setText('No file selected');
			return;
		}
		try {
			this.csvContent = await file.text();
			this.fileStatusEl?.setText(file.name);
		} catch (error) {
			this.fileStatusEl?.setText('Could not read the selected file.');
			this.setPreviewState(
				error instanceof Error ? error.message : String(error),
				'error'
			);
		}
	}

	private previewImport(): void {
		if (!this.csvContent || !this.timeZoneInput || !this.categoryInput) {
			this.setPreviewState('Select a CSV file first.', 'error');
			return;
		}
		try {
			this.importedEntries = parseClockifyCsv(
				this.csvContent,
				this.timeZoneInput.value.trim(),
				this.categoryInput.value,
				this.categories.map((category) => category.name),
				(this.dateFormatInput?.value ?? 'auto') as ClockifyDateFormat
			);
			const existingNames = new Set(
				this.categories.map((category) => category.name.toLocaleLowerCase())
			);
			this.categoriesToCreate = Array.from(
				new Set(
					this.importedEntries
						.map((entry) => entry.category)
						.filter((name) => !existingNames.has(name.toLocaleLowerCase()))
				)
			);
			const dates = this.importedEntries
				.map((entry) => localDate(entry.startUtc, entry.timeZone))
				.sort();
			const splitCount = this.importedEntries.length;
			const sourceRows = countClockifyCsvRows(this.csvContent);
			const categorySummary = this.categoriesToCreate.length > 0
				? ` New categories: ${this.categoriesToCreate.join(', ')}.`
				: '';
			this.setPreviewState(
				`${sourceRows} source entries become ${splitCount} daily entries across ${dates[0]} to ${dates.at(-1)}.${categorySummary}`,
				'ready'
			);
			if (this.importButton) {
				this.importButton.disabled = false;
			}
		} catch (error) {
			this.importedEntries = [];
			this.setPreviewState(
				error instanceof Error ? error.message : String(error),
				'error'
			);
			if (this.importButton) {
				this.importButton.disabled = true;
			}
		}
	}

	private async importEntries(): Promise<void> {
		if (this.importedEntries.length === 0 || !this.importButton) {
			return;
		}
		this.importButton.disabled = true;
		try {
			const entriesByDate = new Map<string, TimeEntry[]>();
			for (const entry of this.importedEntries) {
				const date = localDate(entry.startUtc, entry.timeZone);
				const entries = entriesByDate.get(date) ?? [];
				entries.push(entry);
				entriesByDate.set(date, entries);
			}

			const existingByDate = new Map<string, TimeEntry[]>();
			for (const date of entriesByDate.keys()) {
				existingByDate.set(date, await this.store.readDay(date));
			}
			await this.ensureCategories(this.categoriesToCreate);

			let addedCount = 0;
			let skippedCount = 0;
			for (const [date, imported] of entriesByDate) {
				const existing = existingByDate.get(date) ?? [];
				const signatures = new Set(existing.map(entrySignature));
				const additions = imported.filter((entry) => {
					const signature = entrySignature(entry);
					if (signatures.has(signature)) {
						skippedCount += 1;
						return false;
					}
					signatures.add(signature);
					return true;
				});
				if (additions.length > 0) {
					await this.store.writeDay(date, [...existing, ...additions]);
					addedCount += additions.length;
				}
			}
			new Notice(
				`Imported ${addedCount} entries; skipped ${skippedCount} duplicates.`
			);
			this.close();
		} catch (error) {
			this.setPreviewState(
				error instanceof Error ? error.message : String(error),
				'error'
			);
			this.importButton.disabled = false;
		}
	}

	private clearPreview(): void {
		this.importedEntries = [];
		this.categoriesToCreate = [];
		this.setPreviewState('', 'empty');
		if (this.importButton) {
			this.importButton.disabled = true;
		}
	}

	private setPreviewState(message: string, state: 'empty' | 'ready' | 'error'): void {
		if (!this.previewEl) {
			return;
		}
		this.previewEl.setText(message);
		this.previewEl.classList.toggle('is-empty', state === 'empty');
		this.previewEl.classList.toggle('is-ready', state === 'ready');
		this.previewEl.classList.toggle('is-error', state === 'error');
	}
}

function localDate(timestamp: string, timeZone: string): string {
	const parts = new Intl.DateTimeFormat('en-CA', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		timeZone,
	}).formatToParts(new Date(timestamp));
	const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
	return `${values.year}-${values.month}-${values.day}`;
}

function entrySignature(entry: TimeEntry): string {
	return [
		entry.name,
		entry.category,
		entry.startUtc,
		entry.endUtc,
		entry.timeZone,
	].join('\u0000');
}
