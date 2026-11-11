import { App, Modal } from 'obsidian';
import { TimeCategory } from './settings';
import { TimeEntryStore, TimeEntryTemplate } from './time-entry-store';

export class InsertTemplateModal extends Modal {
	private loadSequence = 0;

	constructor(
		app: App,
		private readonly store: TimeEntryStore,
		private readonly categories: TimeCategory[],
		private readonly targetDate: string,
		private readonly onInsert: (
			template: TimeEntryTemplate
		) => Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('control-time-modal');
		this.contentEl.empty();
		this.contentEl.createEl('h2', {
			text: 'Insert time entries from a template',
		});
		this.contentEl.createEl('p', {
			text: `Choose a template for ${this.targetDate}. Its entries will be shifted to this date.`,
		});

		const templateLabel = this.contentEl.createEl('label', {
			text: 'Template',
		});
		const templateSelect = templateLabel.createEl('select');
		templateSelect.createEl('option', {
			text: 'Choose a template',
			attr: { value: '' },
		});
		const details = this.contentEl.createDiv({
			cls: 'control-time-template-details',
		});
		const message = this.contentEl.createDiv({
			cls: 'control-time-form-error',
			attr: { role: 'status', 'aria-live': 'polite' },
		});
		const actions = this.contentEl.createDiv({
			cls: 'control-time-form-actions',
		});
		const cancelButton = actions.createEl('button', { text: 'Cancel' });
		cancelButton.addEventListener('click', () => this.close());
		const insertButton = actions.createEl('button', {
			text: 'Insert entries',
			cls: 'mod-cta',
		});
		insertButton.disabled = true;

		let templates: TimeEntryTemplate[] = [];
		templateSelect.addEventListener('change', () => {
			const selected = templates.find(
				(template) => template.name === templateSelect.value
			);
			this.renderTemplateDetails(details, selected);
			insertButton.disabled = !selected || selected.entries.length === 0;
			message.setText(
				selected?.entries.length === 0
					? 'This template has no time entries to insert.'
					: ''
			);
		});
		insertButton.addEventListener('click', () => {
			const selected = templates.find(
				(template) => template.name === templateSelect.value
			);
			if (selected) {
				void this.insertTemplate(selected, insertButton, message);
			}
		});
		void this.loadTemplates(templateSelect, message, (loaded) => {
			templates = loaded;
			insertButton.disabled = true;
		});
	}

	onClose(): void {
		this.loadSequence += 1;
		this.contentEl.empty();
	}

	private async loadTemplates(
		select: HTMLSelectElement,
		message: HTMLElement,
		onLoaded: (templates: TimeEntryTemplate[]) => void
	): Promise<void> {
		const sequence = ++this.loadSequence;
		message.setText('Loading templates...');
		try {
			const templates = await this.store.listTemplates();
			if (sequence !== this.loadSequence) {
				return;
			}
			onLoaded(templates);
			for (const template of templates) {
				select.createEl('option', {
					text: template.name,
					attr: { value: template.name },
				});
			}
			if (sequence !== this.loadSequence) {
				return;
			}
			message.setText(
				templates.length === 0 ? 'No templates found.' : ''
			);
			if (templates.length === 1) {
				select.value = templates[0]?.name ?? '';
				select.dispatchEvent(new Event('change'));
			}
		} catch (error) {
			if (sequence !== this.loadSequence) {
				return;
			}
			message.setText(
				error instanceof Error ? error.message : String(error)
			);
		}
	}

	private renderTemplateDetails(
		container: HTMLElement,
		template: TimeEntryTemplate | undefined
	): void {
		container.empty();
		if (!template) {
			return;
		}
		container.addClass('control-time-template-preview');
		const heading = container.createDiv({
			cls: 'control-time-template-preview-heading',
		});
		heading.createEl('h3', { text: template.name });
		heading.createSpan({
			cls: 'control-time-template-source-date',
			text: `Saved from ${template.date}`,
		});

		const entries = [...template.entries].sort(
			(left, right) =>
				Date.parse(left.startUtc) - Date.parse(right.startUtc)
		);
		if (entries.length === 0) {
			container.createEl('p', {
				cls: 'control-time-template-empty',
				text: 'This template has no time entries.',
			});
			return;
		}

		const summary = container.createDiv({
			cls: 'control-time-template-summary',
		});
		const categories = new Set(entries.map((entry) => entry.category));
		const firstEntry = entries[0];
		const lastEntry = entries[entries.length - 1];
		const summaryItems = [
			['Entries', String(entries.length)],
			['Tracked time', formatTotalDuration(entries)],
			['Categories', String(categories.size)],
		];
		if (firstEntry && lastEntry) {
			summaryItems.push([
				'Time span',
				`${formatEntryTime(
					firstEntry.startUtc,
					firstEntry.timeZone
				)} - ${formatEntryTime(lastEntry.endUtc, lastEntry.timeZone)}`,
			]);
		}
		for (const [label, value] of summaryItems) {
			const item = summary.createDiv({
				cls: 'control-time-template-stat',
			});
			item.createSpan({
				cls: 'control-time-template-stat-label',
				text: label,
			});
			item.createSpan({
				cls: 'control-time-template-stat-value',
				text: value,
			});
		}

		const list = container.createEl('ol', {
			cls: 'control-time-template-entry-list',
		});
		for (const entry of entries) {
			const item = list.createEl('li', {
				cls: 'control-time-template-entry',
			});
			const time = item.createDiv({
				cls: 'control-time-template-entry-time',
			});
			time.createSpan({
				cls: 'control-time-template-entry-range',
				text: `${formatEntryTime(
					entry.startUtc,
					entry.timeZone
				)} - ${formatEntryTime(entry.endUtc, entry.timeZone)}`,
			});
			time.createSpan({
				cls: 'control-time-template-entry-duration',
				text: formatDuration(
					getDurationMinutes(entry.startUtc, entry.endUtc)
				),
			});
			const description = item.createDiv({
				cls: 'control-time-template-entry-description',
			});
			description.createSpan({
				cls: 'control-time-template-entry-name',
				text: entry.name,
			});
			const categoryLabel = description.createSpan({
				cls: 'control-time-template-entry-category',
			});
			const category = this.categories.find(
				(item) => item.name === entry.category
			);
			const swatch = categoryLabel.createSpan({
				cls: 'control-time-template-category-swatch',
			});
			swatch.setAttribute('aria-hidden', 'true');
			swatch.style.setProperty(
				'--control-time-category-color',
				category?.color ?? 'var(--interactive-accent)'
			);
			categoryLabel.createSpan({ text: entry.category });
		}
	}

	private async insertTemplate(
		template: TimeEntryTemplate,
		button: HTMLButtonElement,
		message: HTMLElement
	): Promise<void> {
		button.disabled = true;
		message.setText('');
		try {
			await this.onInsert(template);
			this.close();
		} catch (error) {
			message.setText(
				error instanceof Error ? error.message : String(error)
			);
			button.disabled = false;
		}
	}
}

function formatTotalDuration(entries: TimeEntryTemplate['entries']): string {
	const totalMinutes = entries.reduce(
		(total, entry) =>
			total + getDurationMinutes(entry.startUtc, entry.endUtc),
		0
	);
	return `${formatDuration(totalMinutes)} total`;
}

function getDurationMinutes(startUtc: string, endUtc: string): number {
	return Math.round((Date.parse(endUtc) - Date.parse(startUtc)) / 60000);
}

function formatDuration(totalMinutes: number): string {
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	if (hours === 0) {
		return `${minutes}m`;
	}
	return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

function formatEntryTime(timestamp: string, timeZone: string): string {
	return new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		timeZone,
	}).format(new Date(timestamp));
}
