import { App, Modal } from 'obsidian';

export class SaveDayAsTemplateModal extends Modal {
	constructor(
		app: App,
		private readonly defaultName: string,
		private readonly onSave: (name: string) => Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('control-time-modal');
		this.contentEl.empty();
		this.contentEl.createEl('h2', { text: 'Save day as template' });
		const form = this.contentEl.createEl('form', {
			cls: 'control-time-entry-form',
		});
		const nameLabel = form.createEl('label', { text: 'Template name' });
		const nameInput = nameLabel.createEl('input', {
			attr: { type: 'text', required: 'true', maxlength: '120' },
		});
		nameInput.value = this.defaultName;
		const errorMessage = form.createDiv({
			cls: 'control-time-form-error',
			attr: { role: 'alert', 'aria-live': 'polite' },
		});
		const actions = form.createDiv({ cls: 'control-time-form-actions' });
		const cancelButton = actions.createEl('button', {
			text: 'Cancel',
			attr: { type: 'button' },
		});
		cancelButton.addEventListener('click', () => this.close());
		const saveButton = actions.createEl('button', {
			text: 'Save template',
			cls: 'mod-cta',
			attr: { type: 'submit' },
		});
		form.addEventListener('submit', (event: SubmitEvent) => {
			event.preventDefault();
			void this.saveTemplate(nameInput, saveButton, errorMessage);
		});
		nameInput.focus();
		nameInput.select();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async saveTemplate(
		nameInput: HTMLInputElement,
		button: HTMLButtonElement,
		errorMessage: HTMLElement
	): Promise<void> {
		const name = nameInput.value.trim();
		if (!name) {
			errorMessage.setText('Enter a name for this template.');
			nameInput.focus();
			return;
		}
		button.disabled = true;
		errorMessage.setText('');
		try {
			await this.onSave(name);
			this.close();
		} catch (error) {
			errorMessage.setText(
				error instanceof Error ? error.message : String(error)
			);
		} finally {
			button.disabled = false;
		}
	}
}