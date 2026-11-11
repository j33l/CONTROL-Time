import {
	Notice,
	PluginSettingTab,
	Setting,
	SuggestModal,
	TFolder,
	TextComponent,
} from 'obsidian';
import type ControlTimePlugin from './main';
import { isValidCategoryColor, TimeCategory } from './settings';

const CATEGORY_DRAG_DATA_TYPE = 'application/x-control-time-category-index';

export class ControlTimeSettingTab extends PluginSettingTab {
	constructor(private readonly plugin: ControlTimePlugin) {
		super(plugin.app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const title = containerEl.createDiv({
			cls: 'control-time-settings-title',
			text: 'CONTROL Time Settings',
		});
		title.setAttribute('role', 'heading');
		title.setAttribute('aria-level', '2');

		let folderDraft = this.plugin.settings.entryFolder;
		let folderInput: TextComponent | undefined;
		const folderSetting = new Setting(containerEl)
			.setName('Time-entry folder')
			.setDesc('Choose where daily time-entry files are stored.');
		folderSetting.addText((text) => {
			folderInput = text;
			text.setPlaceholder('Folder path')
				.setValue(folderDraft)
				.onChange((value) => {
					folderDraft = value;
					folderSetting.setDesc(
						'Choose where daily time-entry files are stored.'
					);
				});
		});
		folderSetting.addButton((button) => {
			button.setButtonText('Browse').onClick(() => {
				new FolderPickerModal(this.plugin, (path) => {
					folderDraft = path;
					folderInput?.setValue(path);
					void this.saveFolder(path, folderSetting);
				}).open();
			});
		});
		folderSetting.addButton((button) => {
			button
				.setIcon('save')
				.setButtonText('Save folder')
				.setCta()
				.onClick(() => {
					void this.saveFolder(folderDraft, folderSetting);
				});
		});

		new Setting(containerEl)
			.setName('Categories')
			.setHeading()
			.addButton((button) => {
				button
					.setIcon('plus')
					.setButtonText('Add new')
					.setCta()
					.onClick(() => {
						void this.addCategory();
					});
			});
			const categoryHeader = containerEl.createDiv({
				cls: 'control-time-category-header',
			});
			categoryHeader.createSpan({
				cls: 'control-time-category-header-name',
				text: 'Name',
			});
			categoryHeader.createSpan({
				cls: 'control-time-category-header-budget',
				text: 'Budget (Hr)',
			});
		const categoryList = containerEl.createDiv({
			cls: 'control-time-category-list',
		});
		categoryList.setAttribute('role', 'list');
		categoryList.setAttribute('aria-label', 'Categories');
		this.plugin.settings.categories.forEach((category, index) => {
			this.displayCategory(categoryList, category, index);
		});

		const clockifyImportSetting = new Setting(containerEl)
			.setName(
				'Import Clockify detailed report CSV export into daily entries'
			)
			.setDesc(
				'Projects will be mapped to categories, and new categories will be created if needed.'
			)
			.addButton((button) => {
				button
					.setIcon('download')
					.setButtonText('Import CSV')
					.onClick(() => this.plugin.openClockifyImport());
			});
		clockifyImportSetting.settingEl.addClass(
			'control-time-clockify-import-setting'
		);
	}

	private displayCategory(
		containerEl: HTMLElement,
		category: TimeCategory,
		index: number
	): void {
		const setting = new Setting(containerEl)
			.setName(`#${index + 1}`)
			.setDesc('');
		setting.settingEl.addClass('control-time-category-row');
		setting.settingEl.setAttribute('role', 'listitem');
		setting.settingEl.addEventListener('dragover', (event: DragEvent) => {
			event.preventDefault();
			setting.settingEl.addClass('control-time-category-drop-target');
		});
		setting.settingEl.addEventListener('dragleave', () => {
			setting.settingEl.removeClass('control-time-category-drop-target');
		});
		setting.settingEl.addEventListener('drop', (event: DragEvent) => {
			event.preventDefault();
			setting.settingEl.removeClass('control-time-category-drop-target');
			const dragData = event.dataTransfer?.getData(
				CATEGORY_DRAG_DATA_TYPE
			);
			if (!dragData) {
				return;
			}
			const sourceIndex = Number(dragData);
			if (Number.isInteger(sourceIndex)) {
				void this.moveCategoryTo(sourceIndex, index);
			}
		});
		setting.addText((text) => {
			text.setPlaceholder('Category name')
				.setValue(category.name)
				.onChange(async (value) => {
					const name = value.trim();
					const duplicate = this.plugin.settings.categories.some(
						(item, itemIndex) =>
							itemIndex !== index &&
							item.name.toLocaleLowerCase() ===
								name.toLocaleLowerCase()
					);
					if (!name || duplicate) {
						text.setValue(category.name);
						setting.setDesc(
							!name
								? 'Category names cannot be empty.'
								: 'Category names must be unique.'
						);
						return;
					}
					category.name = name;
					setting.setDesc('');
					await this.persistSettings();
				});
		});
		setting.addText((text) => {
			text.inputEl.type = 'number';
			text.inputEl.addClass('control-time-category-budget-input');
			text.inputEl.min = '0';
			text.inputEl.step = '0.25';
			text.setPlaceholder('Weekly budget (hrs)')
				.setValue(String(category.weeklyBudgetHours))
				.onChange(async (value) => {
					const weeklyBudgetHours = Number(value);
					if (
						!Number.isFinite(weeklyBudgetHours) ||
						weeklyBudgetHours < 0
					) {
						return;
					}
					category.weeklyBudgetHours = weeklyBudgetHours;
					await this.persistSettings();
				});
		});
		setting.addColorPicker((picker) => {
			picker.setValue(category.color).onChange(async (color) => {
				if (!isValidCategoryColor(color)) {
					return;
				}
				category.color = color;
				await this.persistSettings();
			});
		});
		setting.addExtraButton((button) => {
			button
				.setIcon('up-chevron')
				.setTooltip('Move category up')
				.onClick(() => {
					void this.moveCategory(index, -1);
				});
		});
		setting.addExtraButton((button) => {
			button
				.setIcon('grip-vertical')
				.setTooltip('Drag to reorder category');
			button.extraSettingsEl.addClass(
				'control-time-category-drag-handle'
			);
			setting.settingEl.insertBefore(
				button.extraSettingsEl,
				setting.settingEl.firstChild
			);
			button.extraSettingsEl.draggable = true;
			button.extraSettingsEl.addEventListener(
				'dragstart',
				(event: DragEvent) => {
					event.dataTransfer?.setData(
						CATEGORY_DRAG_DATA_TYPE,
						String(index)
					);
					if (event.dataTransfer) {
						event.dataTransfer.effectAllowed = 'move';
					}
					setting.settingEl.addClass(
						'control-time-category-dragging'
					);
				}
			);
			button.extraSettingsEl.addEventListener('dragend', () => {
				setting.settingEl.removeClass('control-time-category-dragging');
			});
		});
		setting.addToggle((toggle) => {
			toggle.toggleEl.addClass('control-time-category-active');
			toggle.setValue(category.active).onChange(async (active) => {
				if (
					!active &&
					this.plugin.settings.categories.filter(
						(item) => item.active
					).length <= 1
				) {
					toggle.setValue(true);
					new Notice('At least one category must remain active.');
					return;
				}
				category.active = active;
				await this.persistSettings();
			});
		});
		setting.addExtraButton((button) => {
			button
				.setIcon('down-chevron')
				.setTooltip('Move category down')
				.onClick(() => {
					void this.moveCategory(index, 1);
				});
		});
		setting.addExtraButton((button) => {
			button.extraSettingsEl.addClass('control-time-category-delete');
			button
				.setIcon('trash')
				.setTooltip('Remove category')
				.onClick(() => {
					void this.removeCategory(index);
				});
		});
	}

	private async saveFolder(path: string, setting: Setting): Promise<void> {
		try {
			this.plugin.settings.entryFolder = this.plugin.setEntryFolder(path);
			await this.plugin.saveSettings();
			setting.setDesc(
				`Time entries will be stored in ${this.plugin.settings.entryFolder}.`
			);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			setting.setDesc(`Invalid folder: ${message}`);
		}
	}

	private async addCategory(): Promise<void> {
		const names = new Set(
			this.plugin.settings.categories.map((category) =>
				category.name.toLocaleLowerCase()
			)
		);
		let name = 'New category';
		let suffix = 2;
		while (names.has(name.toLocaleLowerCase())) {
			name = `New category ${suffix}`;
			suffix += 1;
		}
		this.plugin.settings.categories.push({
			name,
			color: '#4c9f8b',
			weeklyBudgetHours: 0,
			active: true,
			sortOrder: this.plugin.settings.categories.length,
		});
		await this.persistSettings();
		this.display();
	}

	private async removeCategory(index: number): Promise<void> {
		if (this.plugin.settings.categories.length <= 1) {
			new Notice('At least one category must remain.');
			return;
		}
		this.plugin.settings.categories.splice(index, 1);
		this.updateSortOrder();
		await this.persistSettings();
		this.display();
	}

	private async moveCategory(index: number, offset: number): Promise<void> {
		const categories = this.plugin.settings.categories;
		const targetIndex = index + offset;
		if (targetIndex < 0 || targetIndex >= categories.length) {
			return;
		}
		await this.moveCategoryTo(index, targetIndex);
	}

	private async moveCategoryTo(
		sourceIndex: number,
		targetIndex: number
	): Promise<void> {
		const categories = this.plugin.settings.categories;
		if (
			sourceIndex < 0 ||
			sourceIndex >= categories.length ||
			targetIndex < 0 ||
			targetIndex >= categories.length ||
			sourceIndex === targetIndex
		) {
			return;
		}
		const [category] = categories.splice(sourceIndex, 1);
		if (!category) {
			return;
		}
		categories.splice(targetIndex, 0, category);
		this.updateSortOrder();
		await this.persistSettings();
		this.display();
	}

	private updateSortOrder(): void {
		this.plugin.settings.categories.forEach((category, index) => {
			category.sortOrder = index;
		});
	}

	private async persistSettings(): Promise<void> {
		try {
			await this.plugin.saveSettings();
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			new Notice(`Could not save settings: ${message}`);
		}
	}
}

class FolderPickerModal extends SuggestModal<TFolder> {
	constructor(
		plugin: ControlTimePlugin,
		private readonly onChoose: (path: string) => void
	) {
		super(plugin.app);
		this.setPlaceholder('Search vault folders');
	}

	getSuggestions(query: string): TFolder[] {
		const normalizedQuery = query.toLocaleLowerCase();
		return this.app.vault
			.getAllLoadedFiles()
			.filter(
				(file): file is TFolder =>
					file instanceof TFolder && file.path.length > 0
			)
			.filter((folder) =>
				folder.path.toLocaleLowerCase().includes(normalizedQuery)
			)
			.sort((left, right) => left.path.localeCompare(right.path));
	}

	renderSuggestion(folder: TFolder, element: HTMLElement): void {
		element.setText(folder.path);
	}

	onChooseSuggestion(folder: TFolder): void {
		this.onChoose(folder.path);
	}
}
