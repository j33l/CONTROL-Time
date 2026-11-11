import { App, Modal } from 'obsidian';
import { TimeEntry } from './time-entry';
import { TimeEntryStore } from './time-entry-store';

export class InsertDateModal extends Modal {
	private loadSequence = 0;

	constructor(
		app: App,
		private readonly store: TimeEntryStore,
		private readonly targetDate: string,
		private readonly onInsert: (
			sourceDate: string,
			entries: TimeEntry[]
		) => Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('control-time-modal');
		this.contentEl.empty();
		this.contentEl.createEl('h2', {
			text: 'Insert time entries from a date',
		});
		this.contentEl.createEl('p', {
			text: `Choose a source date for ${this.targetDate}. Its entries will be shifted to this date.`,
		});

		const dateLabel = this.contentEl.createEl('label');
		dateLabel.createSpan({ text: 'Source date' });
		const dateInput = dateLabel.createEl('input', {
			attr: { type: 'date' },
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

		let selectedEntries: TimeEntry[] = [];
		const validateSourceDate = (sourceDate: string): boolean => {
			if (!sourceDate) {
				selectedEntries = [];
				details.empty();
				message.setText('');
				insertButton.disabled = true;
				return false;
			}
			if (sourceDate === this.targetDate) {
				selectedEntries = [];
				details.empty();
				message.setText('Choose a different date than the target date.');
				insertButton.disabled = true;
				return false;
			}
			return true;
		};
		dateInput.addEventListener('change', () => {
			if (!validateSourceDate(dateInput.value)) {
				return;
			}
			void this.loadDateEntries(
				dateInput.value,
				details,
				message,
				insertButton,
				(entries) => {
					selectedEntries = entries;
				}
			);
		});
		insertButton.addEventListener('click', () => {
			const sourceDate = dateInput.value;
			if (!sourceDate) {
				message.setText('Select a source date to continue.');
				return;
			}
			if (sourceDate === this.targetDate) {
				message.setText('Choose a different date than the target date.');
				insertButton.disabled = true;
				return;
			}
			if (selectedEntries.length > 0) {
				void this.insertEntries(
					sourceDate,
					selectedEntries,
					insertButton,
					message
				);
			}
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async loadDateEntries(
		date: string,
		details: HTMLElement,
		message: HTMLElement,
		button: HTMLButtonElement,
		onLoaded: (entries: TimeEntry[]) => void
	): Promise<void> {
		const sequence = ++this.loadSequence;
		onLoaded([]);
		details.empty();
		button.disabled = true;
		message.setText(date ? 'Loading time entries...' : '');
		if (!date) {
			return;
		}

		try {
			const entries = await this.store.readDay(date);
			if (sequence !== this.loadSequence) {
				return;
			}
			onLoaded(entries);
			if (entries.length === 0) {
				message.setText('No time entries found for this date.');
				return;
			}
			this.renderEntries(details, entries);
			message.setText('');
			button.disabled = false;
		} catch (error) {
			if (sequence !== this.loadSequence) {
				return;
			}
			message.setText(
				error instanceof Error ? error.message : String(error)
			);
		}
	}

	private renderEntries(container: HTMLElement, entries: TimeEntry[]): void {
		container.createEl('p', {
			text: `${entries.length} entries, ${formatTotalDuration(entries)} total`,
		});
		const list = container.createEl('ul');
		for (const entry of entries) {
			const start = formatEntryTime(entry.startUtc, entry.timeZone);
			const end = formatEntryTime(entry.endUtc, entry.timeZone);
			list.createEl('li', {
				text: `${entry.name} (${entry.category}), ${start} to ${end}`,
			});
		}
	}

	private async insertEntries(
		date: string,
		entries: TimeEntry[],
		button: HTMLButtonElement,
		message: HTMLElement
	): Promise<void> {
		if (!date) {
			message.setText('Select a source date to continue.');
			button.disabled = true;
			return;
		}
		if (date === this.targetDate) {
			message.setText('Choose a different date than the target date.');
			button.disabled = true;
			return;
		}
		if (entries.length === 0) {
			message.setText('No time entries were selected to insert.');
			button.disabled = true;
			return;
		}
		button.disabled = true;
		message.setText('');
		try {
			await this.onInsert(date, entries);
			this.close();
		} catch (error) {
			message.setText(
				error instanceof Error ? error.message : String(error)
			);
			button.disabled = false;
		}
	}
}

function formatTotalDuration(entries: TimeEntry[]): string {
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
