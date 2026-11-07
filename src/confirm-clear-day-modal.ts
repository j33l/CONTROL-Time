import { App, Modal } from 'obsidian';

export class ConfirmClearDayModal extends Modal {
	constructor(
		app: App,
		private readonly date: string,
		private readonly onConfirm: () => Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('control-time-modal');
		this.contentEl.empty();
		this.contentEl.createEl('h2', {
			text: `Clear all time entries for ${this.date}?`,
		});
		this.contentEl.createEl('p', {
			text: 'This cannot be undone.',
		});
		const actions = this.contentEl.createDiv({
			cls: 'control-time-form-actions',
		});
		const cancelButton = actions.createEl('button', { text: 'Cancel' });
		cancelButton.addEventListener('click', () => this.close());
		const clearButton = actions.createEl('button', {
			text: 'Clear entries',
			cls: 'mod-warning',
		});
		clearButton.addEventListener('click', () => {
			void this.confirmClear(clearButton, actions);
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async confirmClear(
		button: HTMLButtonElement,
		container: HTMLElement
	): Promise<void> {
		button.disabled = true;
		try {
			await this.onConfirm();
			this.close();
		} catch (error) {
			button.disabled = false;
			container.createDiv({
				cls: 'control-time-form-error',
				text: error instanceof Error ? error.message : String(error),
			});
		}
	}
}
