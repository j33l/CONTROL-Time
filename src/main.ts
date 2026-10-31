import { Notice, Plugin } from 'obsidian';
import { TimeEntryStore } from './time-entry-store';

export default class ControlTimePlugin extends Plugin {
	timeEntries!: TimeEntryStore;

	onload(): void {
		this.timeEntries = new TimeEntryStore(this.app.vault);
		this.addCommand({
			id: 'open-todays-time-entries',
			name: "Open today's time entries",
			callback: async () => {
				const date = getLocalDate();
				const path = this.timeEntries.getFilePath(date);
				try {
					let entries = await this.timeEntries.readDay(date);
					if (!this.app.vault.getAbstractFileByPath(path)) {
						await this.timeEntries.writeDay(date, []);
						entries = await this.timeEntries.readDay(date);
					}
					await this.app.workspace.openLinkText(path, '', true);
					new Notice(`Opened ${path} with ${entries.length} entries.`);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					new Notice(`Could not open today's time entries: ${message}`);
				}
			},
		});
	}
}

function getLocalDate(): string {
	const parts = new Intl.DateTimeFormat(undefined, {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).formatToParts(new Date());
	const year = parts.find((part) => part.type === 'year')?.value;
	const month = parts.find((part) => part.type === 'month')?.value;
	const day = parts.find((part) => part.type === 'day')?.value;
	if (!year || !month || !day) {
		throw new Error('Unable to determine the local date.');
	}
	return `${year}-${month}-${day}`;
}
