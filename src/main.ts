import { Notice, Plugin } from 'obsidian';
import { TimeEntryStore } from './time-entry-store';
import { ControlTimeSettingTab } from './settings-tab';
import {
	ControlTimeSettings,
	DEFAULT_SETTINGS,
	getDefaultCategory,
	normalizeSettings,
} from './settings';
import { TimeEntryView, TIME_ENTRY_VIEW_TYPE } from './calendar-view';
import { AnalysisView, ANALYSIS_VIEW_TYPE } from './analysis-view';

export default class ControlTimePlugin extends Plugin {
	timeEntries!: TimeEntryStore;
	settings!: ControlTimeSettings;

	async onload(): Promise<void> {
		this.settings = normalizeSettings(
			(await this.loadData()) ?? DEFAULT_SETTINGS
		);
		this.timeEntries = new TimeEntryStore(
			this.app.vault,
			this.settings.entryFolder
		);
		this.addSettingTab(new ControlTimeSettingTab(this));
		this.registerView(
			TIME_ENTRY_VIEW_TYPE,
			(leaf) => new TimeEntryView(leaf, this)
		);
		this.registerView(
			ANALYSIS_VIEW_TYPE,
			(leaf) => new AnalysisView(leaf, this)
		);
		this.addRibbonIcon(
			'calendar-days',
			'CONTROL Time -- calendar view',
			() => this.activateTimeEntryView()
		);
		this.addRibbonIcon(
			'chart-no-axes-combined',
			'CONTROL Time -- analysis view',
			() => this.activateAnalysisView()
		);
		this.addCommand({
			id: 'open-calendar-view',
			name: 'Open Calendar View',
			callback: () => this.activateTimeEntryView(),
		});
		this.addCommand({
			id: 'open-analysis-view',
			name: 'Open Analysis View',
			callback: () => this.activateAnalysisView(),
		});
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
					new Notice(
						`Opened ${path} with ${entries.length} entries.`
					);
				} catch (error) {
					const message =
						error instanceof Error ? error.message : String(error);
					new Notice(
						`Could not open today's time entries: ${message}`
					);
				}
			},
		});
	}

	async activateTimeEntryView(): Promise<void> {
		try {
			const existingLeaf =
				this.app.workspace.getLeavesOfType(TIME_ENTRY_VIEW_TYPE)[0];
			const leaf = existingLeaf ?? this.app.workspace.getLeaf('tab');
			await leaf.setViewState({
				type: TIME_ENTRY_VIEW_TYPE,
				active: true,
			});
			this.app.workspace.setActiveLeaf(leaf, { focus: true });
			new Notice('Current week in Calendar view opened.');
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			new Notice(`Could not open time entries: ${message}`);
		}
	}

	async activateAnalysisView(): Promise<void> {
		try {
			const existingLeaf =
				this.app.workspace.getLeavesOfType(ANALYSIS_VIEW_TYPE)[0];
			const leaf = existingLeaf ?? this.app.workspace.getLeaf('tab');
			await leaf.setViewState({
				type: ANALYSIS_VIEW_TYPE,
				active: true,
			});
			this.app.workspace.setActiveLeaf(leaf, { focus: true });
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			new Notice(`Could not open analysis: ${message}`);
		}
	}

	setEntryFolder(path: string): string {
		return this.timeEntries.setFolderPath(path);
	}

	getDefaultCategory(): string {
		return getDefaultCategory(this.settings);
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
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
