import { App, Modal } from 'obsidian';
import { TimeEntryStore, TimeEntryTemplate } from './time-entry-store';

export class InsertTemplateModal extends Modal {
	constructor(
		app: App,
		private readonly store: TimeEntryStore,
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
		this.contentEl.empty();
	}

	private async loadTemplates(
		select: HTMLSelectElement,
		message: HTMLElement,
		onLoaded: (templates: TimeEntryTemplate[]) => void
	): Promise<void> {
		message.setText('Loading templates...');
		try {
			const templates = await this.store.listTemplates();
			onLoaded(templates);
			for (const template of templates) {
				select.createEl('option', {
					text: template.name,
					attr: { value: template.name },
				});
			}
			message.setText(
				templates.length === 0 ? 'No templates found.' : ''
			);
			if (templates.length === 1) {
				select.value = templates[0]?.name ?? '';
				select.dispatchEvent(new Event('change'));
			}
		} catch (error) {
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
		container.createEl('h3', { text: template.name });
		container.createEl('p', { text: `Saved from: ${template.date}` });
		container.createEl('p', {
			text: `${template.entries.length} entries, ${formatTotalDuration(
				template.entries
			)}`,
		});
		const list = container.createEl('ul');
		for (const entry of template.entries) {
			const start = formatEntryTime(entry.startUtc, entry.timeZone);
			const end = formatEntryTime(entry.endUtc, entry.timeZone);
			list.createEl('li', {
				text: `${entry.name} (${entry.category}), ${start} to ${end}`,
			});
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
			total +
			Math.round(
				(Date.parse(entry.endUtc) - Date.parse(entry.startUtc)) / 60000
			),
		0
	);
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	if (hours === 0) {
		return `${minutes}m total`;
	}
	return minutes === 0 ? `${hours}h total` : `${hours}h ${minutes}m total`;
}

function formatEntryTime(timestamp: string, timeZone: string): string {
	return new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		timeZone,
	}).format(new Date(timestamp));
}
