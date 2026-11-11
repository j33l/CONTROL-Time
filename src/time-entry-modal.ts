import { App, Modal, setIcon } from 'obsidian';
import { TimeEntry, TimeEntrySuggestion } from './time-entry';

export interface TimeEntryCategoryOption {
	name: string;
	color: string;
	weeklyBudgetHours: number;
}

export class TimeEntryModal extends Modal {
	constructor(
		app: App,
		private readonly date: string,
		private readonly categories: TimeEntryCategoryOption[],
		private readonly existingEntry: TimeEntry | undefined,
		private readonly onSave: (
			date: string,
			entry: TimeEntry
		) => Promise<void>,
		private readonly onDelete?: (id: string) => Promise<void>,
		private readonly initialStartTime?: string,
		private readonly initialEndTime?: string,
		private readonly getRecentSuggestions?: (
			date: string
		) => Promise<TimeEntrySuggestion[]>,
		private readonly getCategoryWeekDuration?: (
			categoryName: string,
			date: string
		) => Promise<number>
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('control-time-modal');
		this.contentEl.empty();
		this.contentEl.createEl('h2', {
			text: this.existingEntry ? 'Edit time entry' : 'New time entry',
		});

		const form = this.contentEl.createEl('form', {
			cls: 'control-time-entry-form',
		});
		const nameField = form.createDiv({ cls: 'control-time-name-field' });
		const nameInput = this.addTextField(nameField, 'Name', 'text');
		nameInput.maxLength = 120;
		nameInput.required = true;
		nameInput.value = this.existingEntry?.name ?? '';

		const categoryDateFields = form.createDiv({
			cls: 'control-time-category-date-fields',
		});
		const categoryField = categoryDateFields.createDiv({
			cls: 'control-time-category-field',
		});
		categoryField.createSpan({
			cls: 'control-time-field-label',
			text: 'Category',
		});
		const categoryPicker = addCategoryPicker(
			categoryField,
			this.categories,
			this.existingEntry?.category ?? this.categories[0]?.name ?? ''
		);
		const categoryInput = categoryPicker.input;
		const dateInput = this.addTextField(categoryDateFields, 'Date', 'date');
		dateInput.value = this.date;
		const getCategoryWeekDuration = this.getCategoryWeekDuration;
		const budgetStatus =
			this.existingEntry || !getCategoryWeekDuration
				? undefined
				: categoryField.createDiv({
						cls: 'control-time-budget-status',
						attr: { 'aria-live': 'polite' },
				  });
		let budgetRequestId = 0;
		const updateBudgetStatus = async (): Promise<void> => {
			if (!budgetStatus || !getCategoryWeekDuration) {
				return;
			}
			const requestId = ++budgetRequestId;
			const selectedCategory = this.categories.find(
				(category) => category.name === categoryInput.value
			);
			if (!selectedCategory || selectedCategory.weeklyBudgetHours <= 0) {
				budgetStatus.setText('No weekly budget set.');
				budgetStatus.removeClass('control-time-budget-overrun');
				return;
			}
			if (!dateInput.value) {
				budgetStatus.setText('Select a date to check the weekly budget.');
				budgetStatus.removeClass('control-time-budget-overrun');
				return;
			}
			budgetStatus.setText('Checking weekly budget...');
			budgetStatus.removeClass('control-time-budget-overrun');
			try {
				const spentMilliseconds = await getCategoryWeekDuration(
					selectedCategory.name,
					dateInput.value
				);
				if (requestId !== budgetRequestId) {
					return;
				}
				const remainingMinutes = Math.round(
					(selectedCategory.weeklyBudgetHours * 60 * 60 * 1000 -
						spentMilliseconds) /
						60000
				);
				const remainingDuration =
					formatDuration(Math.abs(remainingMinutes)) || '0m';
				budgetStatus.setText(
					`Remaining this week: ${remainingMinutes < 0 ? '-' : ''}${remainingDuration}`
				);
				if (remainingMinutes < 0) {
					budgetStatus.addClass('control-time-budget-overrun');
				} else {
					budgetStatus.removeClass('control-time-budget-overrun');
				}
			} catch {
				if (requestId === budgetRequestId) {
					budgetStatus.setText('Could not load the weekly budget.');
				}
			}
		};
		categoryPicker.onChange(() => void updateBudgetStatus());
		dateInput.addEventListener('change', () => void updateBudgetStatus());
		if (budgetStatus) {
			void updateBudgetStatus();
		}

		const timeFields = form.createDiv({ cls: 'control-time-time-fields' });
		const startInput = this.addTextField(timeFields, 'Start time', 'time');
		startInput.required = true;
		const durationField = timeFields.createDiv({
			cls: 'control-time-duration-field',
		});
		const durationLabel = durationField.createEl('label', {
			text: 'Duration',
		});
		const durationInput = durationLabel.createEl('input', {
			attr: {
				type: 'text',
				required: 'true',
			},
		});
		const endInput = this.addTextField(timeFields, 'End time', 'time');
		endInput.required = true;
		const initialTimes = this.existingEntry
			? {
					start: formatTimeInput(
						this.existingEntry.startUtc,
						this.existingEntry.timeZone
					),
					end: formatTimeInput(
						this.existingEntry.endUtc,
						this.existingEntry.timeZone
					),
			  }
			: {
					start: this.initialStartTime ?? '09:00',
					end: this.initialEndTime ?? '10:00',
			  };
		startInput.value = initialTimes.start;
		endInput.value = initialTimes.end;
		const updateDurationFromTimes = (): void => {
			const startMinutes = parseTimeInput(startInput.value);
			const endMinutes = parseTimeInput(endInput.value);
			const duration =
				startMinutes !== undefined &&
				endMinutes !== undefined &&
				endMinutes > startMinutes
					? endMinutes - startMinutes
					: undefined;
			durationInput.value =
				duration === undefined ? '' : formatDuration(duration);
			durationInput.setCustomValidity('');
		};
		const updateEndFromDuration = (): void => {
			const startMinutes = parseTimeInput(startInput.value);
			const duration = parseDurationInput(durationInput.value);
			if (duration === undefined) {
				durationInput.setCustomValidity(
					'Enter a duration like 1h 30m.'
				);
				return;
			}
			if (startMinutes === undefined) {
				durationInput.setCustomValidity(
					'Enter a valid start time first.'
				);
				return;
			}
			if (duration < 1 || startMinutes + duration > 1439) {
				durationInput.setCustomValidity(
					'The duration must end before midnight.'
				);
				return;
			}
			durationInput.setCustomValidity('');
			endInput.value = formatTimeFromMinutes(startMinutes + duration);
			updateDurationFromTimes();
		};
		startInput.addEventListener('input', updateDurationFromTimes);
		endInput.addEventListener('input', updateDurationFromTimes);
		durationInput.addEventListener('input', updateEndFromDuration);
		updateDurationFromTimes();
		const suggestionControl = this.getRecentSuggestions
			? addEntrySuggestions(
					nameField,
					nameInput,
					dateInput,
					categoryPicker,
					startInput,
					durationInput,
					updateEndFromDuration,
					this.getRecentSuggestions
			  )
			: undefined;
		const durationControls = form.createDiv({
			cls: 'control-time-duration-controls',
		});
		durationControls.createSpan({
			cls: 'control-time-field-label',
			text: 'Adjust end time',
		});
		const durationButtons = durationControls.createDiv({
			cls: 'control-time-duration-buttons',
		});
		for (const [label, offsetMinutes] of [
			['-45m', -45],
			['-15m', -15],
			['-30m', -30],
			['+30m', 30],
			['+15m', 15],
		] as const) {
			const button = durationButtons.createEl('button', {
				text: label,
				attr: { type: 'button' },
			});
			button.addEventListener('click', () => {
				adjustTimeInput(endInput, offsetMinutes);
				updateDurationFromTimes();
			});
		}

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
		if (this.existingEntry && this.onDelete) {
			actions.addClass('control-time-form-actions-with-delete');
			const deleteButton = actions.createEl('button', {
				cls: 'control-time-delete-button clickable-icon',
				attr: {
					type: 'button',
					'aria-label': 'Delete time entry',
					title: 'Delete time entry',
					'data-tooltip-position': 'top',
				},
			});
			setIcon(deleteButton, 'trash-2');
			deleteButton.addEventListener('click', () => {
				void this.deleteEntry(deleteButton, errorMessage);
			});
		}
		if (this.existingEntry) {
			const duplicateButton = actions.createEl('button', {
				text: 'Duplicate',
				attr: { type: 'button' },
			});
			duplicateButton.addEventListener('click', () => {
				void this.duplicateEntry(duplicateButton, errorMessage);
			});
		}
		const saveButton = actions.createEl('button', {
			text: 'Save entry',
			cls: 'mod-cta',
			attr: { type: 'submit' },
		});
		const saveNextButton = this.existingEntry
			? undefined
			: actions.createEl('button', {
					text: 'Save and next',
					attr: { type: 'submit' },
			  });

		form.addEventListener('submit', (event: SubmitEvent) => {
			event.preventDefault();
			void this.saveEntry(
				nameInput,
				dateInput,
				categoryInput,
				startInput,
				endInput,
				errorMessage,
				saveButton,
				saveNextButton,
				event.submitter === saveNextButton,
				updateDurationFromTimes
			);
		});
		nameInput.addEventListener('keydown', (event: KeyboardEvent) => {
			if (event.key !== 'Enter' || event.isComposing) {
				return;
			}
			event.preventDefault();
			if (suggestionControl?.selectActive()) {
				return;
			}
			const submitButton =
				!event.shiftKey && saveNextButton ? saveNextButton : saveButton;
			form.requestSubmit(submitButton);
		});
		nameInput.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private addTextField(
		container: HTMLElement,
		labelText: string,
		type: string
	): HTMLInputElement {
		const label = container.createEl('label', { text: labelText });
		return label.createEl('input', {
			attr: { type, required: 'true' },
		});
	}

	private async saveEntry(
		nameInput: HTMLInputElement,
		dateInput: HTMLInputElement,
		categoryInput: HTMLInputElement,
		startInput: HTMLInputElement,
		endInput: HTMLInputElement,
		errorMessage: HTMLElement,
		saveButton: HTMLButtonElement,
		saveNextButton: HTMLButtonElement | undefined,
		advanceToNextHour: boolean,
		updateDurationFromTimes: () => void
	): Promise<void> {
		errorMessage.setText('');
		const name = nameInput.value.trim();
		if (!name) {
			errorMessage.setText('Enter a name for this entry.');
			nameInput.focus();
			return;
		}
		const timeZone =
			this.existingEntry?.timeZone ??
			Intl.DateTimeFormat().resolvedOptions().timeZone;
		try {
			const startUtc = wallTimeToUtc(
				dateInput.value,
				startInput.value,
				timeZone
			);
			const endUtc = wallTimeToUtc(
				dateInput.value,
				endInput.value,
				timeZone
			);
			if (Date.parse(endUtc) <= Date.parse(startUtc)) {
				throw new Error('End time must be later than start time.');
			}
			const entry: TimeEntry = {
				id: this.existingEntry?.id ?? window.crypto.randomUUID(),
				name,
				category: categoryInput.value,
				startUtc,
				endUtc,
				timeZone,
			};
			saveButton.disabled = true;
			if (saveNextButton) {
				saveNextButton.disabled = true;
			}
			await this.onSave(dateInput.value, entry);
			if (advanceToNextHour) {
				const nextStart = parseTimeInput(startInput.value);
				const nextEnd = parseTimeInput(endInput.value);
				if (
					nextStart === undefined ||
					nextEnd === undefined ||
					nextStart + 60 > 1439 ||
					nextEnd + 60 > 1439
				) {
					errorMessage.setText(
						'Entry saved, but the next hour is past midnight.'
					);
					return;
				}
				startInput.value = formatTimeFromMinutes(nextStart + 60);
				endInput.value = formatTimeFromMinutes(nextEnd + 60);
				nameInput.value = '';
				updateDurationFromTimes();
				nameInput.focus();
			} else {
				this.close();
			}
		} catch (error) {
			errorMessage.setText(
				error instanceof Error ? error.message : String(error)
			);
		} finally {
			saveButton.disabled = false;
			if (saveNextButton) {
				saveNextButton.disabled = false;
			}
		}
	}

	private async duplicateEntry(
		button: HTMLButtonElement,
		errorMessage: HTMLElement
	): Promise<void> {
		if (!this.existingEntry) {
			return;
		}
		button.disabled = true;
		errorMessage.setText('');
		try {
			await this.onSave(this.date, {
				...this.existingEntry,
				id: window.crypto.randomUUID(),
			});
			this.close();
		} catch (error) {
			button.disabled = false;
			errorMessage.setText(
				error instanceof Error ? error.message : String(error)
			);
		}
	}

	private async deleteEntry(
		button: HTMLButtonElement,
		errorMessage: HTMLElement
	): Promise<void> {
		if (!this.existingEntry || !this.onDelete) {
			return;
		}
		if (button.dataset.confirm !== 'true') {
			button.dataset.confirm = 'true';
			button.setText('Confirm delete');
			errorMessage.setText('Delete this time entry?');
			return;
		}
		button.disabled = true;
		try {
			await this.onDelete(this.existingEntry.id);
			this.close();
		} catch (error) {
			button.disabled = false;
			errorMessage.setText(
				error instanceof Error ? error.message : String(error)
			);
		}
	}
}

interface CategoryPickerControl {
	input: HTMLInputElement;
	setValue: (categoryName: string) => void;
	onChange: (listener: () => void) => void;
}

interface EntrySuggestionControl {
	selectActive: () => boolean;
}

function addEntrySuggestions(
	container: HTMLElement,
	nameInput: HTMLInputElement,
	dateInput: HTMLInputElement,
	categoryPicker: CategoryPickerControl,
	startInput: HTMLInputElement,
	durationInput: HTMLInputElement,
	updateEndFromDuration: () => void,
	getRecentSuggestions: (date: string) => Promise<TimeEntrySuggestion[]>
): EntrySuggestionControl {
	const listId = `control-time-entry-suggestions-${window.crypto.randomUUID()}`;
	const list = container.createDiv({
		cls: 'control-time-entry-suggestions',
		attr: {
			id: listId,
			role: 'listbox',
			'aria-label': 'Matching time entries',
		},
	});
	list.hidden = true;
	nameInput.setAttribute('role', 'combobox');
	nameInput.setAttribute('aria-autocomplete', 'list');
	nameInput.setAttribute('aria-expanded', 'false');
	nameInput.setAttribute('aria-controls', listId);

	let suggestions: TimeEntrySuggestion[] = [];
	let visibleSuggestions: TimeEntrySuggestion[] = [];
	let activeIndex = -1;
	let requestId = 0;
	const close = (): void => {
		list.hidden = true;
		nameInput.setAttribute('aria-expanded', 'false');
		nameInput.removeAttribute('aria-activedescendant');
		activeIndex = -1;
	};
	const setActive = (index: number): void => {
		activeIndex = index;
		for (
			let optionIndex = 0;
			optionIndex < list.children.length;
			optionIndex += 1
		) {
			const option = list.children[optionIndex];
			if (!(option instanceof HTMLElement)) {
				continue;
			}
			const isActive = optionIndex === activeIndex;
			option.setAttribute('aria-selected', String(isActive));
			if (isActive) {
				nameInput.setAttribute('aria-activedescendant', option.id);
			}
		}
	};
	const selectSuggestion = (suggestion: TimeEntrySuggestion): void => {
		nameInput.value = suggestion.name;
		categoryPicker.setValue(suggestion.category);
		durationInput.value = formatDuration(suggestion.durationMinutes);
		updateEndFromDuration();
		close();
		nameInput.focus();
	};
	const render = (): void => {
		list.empty();
		activeIndex = -1;
		nameInput.removeAttribute('aria-activedescendant');
		const query = nameInput.value.trim().toLocaleLowerCase();
		visibleSuggestions = query
			? suggestions
					.filter((suggestion) =>
						suggestion.name
							.trim()
							.toLocaleLowerCase()
							.startsWith(query)
					)
					.slice(0, 8)
			: [];
		for (let index = 0; index < visibleSuggestions.length; index += 1) {
			const suggestion = visibleSuggestions[index];
			if (!suggestion) {
				continue;
			}
			const option = list.createDiv({
				cls: 'control-time-entry-suggestion',
				attr: {
					id: `${listId}-option-${index}`,
					role: 'option',
					'aria-selected': 'false',
				},
			});
			option.createSpan({
				cls: 'control-time-entry-suggestion-name',
				text: suggestion.name,
			});
			option.createSpan({
				cls: 'control-time-entry-suggestion-details',
				text: `${suggestion.category} | ${formatDuration(
					suggestion.durationMinutes
				)}`,
			});
			option.addEventListener('mousedown', (event: MouseEvent) => {
				event.preventDefault();
			});
			option.addEventListener('click', () =>
				selectSuggestion(suggestion)
			);
		}
		const expanded = visibleSuggestions.length > 0;
		list.hidden = !expanded;
		nameInput.setAttribute('aria-expanded', String(expanded));
	};
	const loadSuggestions = async (date: string): Promise<void> => {
		const currentRequest = ++requestId;
		suggestions = [];
		render();
		try {
			const loadedSuggestions = await getRecentSuggestions(date);
			if (currentRequest !== requestId) {
				return;
			}
			suggestions = loadedSuggestions;
			render();
		} catch {
			if (currentRequest === requestId) {
				suggestions = [];
				render();
			}
		}
	};
	nameInput.addEventListener('input', render);
	nameInput.addEventListener('keydown', (event: KeyboardEvent) => {
		if (event.key === 'Escape' && !list.hidden) {
			event.preventDefault();
			close();
		} else if (event.key === 'ArrowDown' && visibleSuggestions.length > 0) {
			event.preventDefault();
			if (list.hidden) {
				render();
			}
			setActive((activeIndex + 1) % visibleSuggestions.length);
		} else if (event.key === 'ArrowUp' && visibleSuggestions.length > 0) {
			event.preventDefault();
			if (list.hidden) {
				render();
			}
			setActive(
				(activeIndex - 1 + visibleSuggestions.length) %
					visibleSuggestions.length
			);
		}
	});
	dateInput.addEventListener('change', () => {
		void loadSuggestions(dateInput.value);
	});
	container.addEventListener('focusout', (event: FocusEvent) => {
		if (
			!(event.relatedTarget instanceof Node) ||
			!container.contains(event.relatedTarget)
		) {
			close();
		}
	});
	void loadSuggestions(dateInput.value);
	return {
		selectActive: () => {
			const suggestion = visibleSuggestions[activeIndex];
			if (list.hidden || !suggestion) {
				return false;
			}
			selectSuggestion(suggestion);
			return true;
		},
	};
}

function parseTimeInput(time: string): number | undefined {
	const match = /^(\d{2}):(\d{2})$/.exec(time);
	if (!match) {
		return undefined;
	}
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	if (hour > 23 || minute > 59) {
		return undefined;
	}
	return hour * 60 + minute;
}

function parseDurationInput(value: string): number | undefined {
	const match = /^\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*$/i.exec(value);
	if (!match || (!match[1] && !match[2])) {
		return undefined;
	}
	const duration = Number(match[1] ?? 0) * 60 + Number(match[2] ?? 0);
	return Number.isSafeInteger(duration) ? duration : undefined;
}

function formatDuration(totalMinutes: number): string {
	const hours = Math.floor(totalMinutes / 60);
	const minutes = totalMinutes % 60;
	return [hours ? `${hours}h` : '', minutes ? `${minutes}m` : '']
		.filter(Boolean)
		.join(' ');
}

function formatTimeFromMinutes(totalMinutes: number): string {
	const hour = Math.floor(totalMinutes / 60);
	const minute = totalMinutes % 60;
	return `${String(hour).padStart(2, '0')}:${String(minute).padStart(
		2,
		'0'
	)}`;
}

function adjustTimeInput(input: HTMLInputElement, offsetMinutes: number): void {
	const match = /^(\d{2}):(\d{2})$/.exec(input.value);
	if (!match) {
		return;
	}
	const hour = Number(match[1]);
	const minute = Number(match[2]);
	const currentMinutes = hour * 60 + minute;
	if (hour > 23 || minute > 59) {
		return;
	}
	const adjustedMinutes = Math.max(
		0,
		Math.min(23 * 60 + 59, currentMinutes + offsetMinutes)
	);
	input.value = `${String(Math.floor(adjustedMinutes / 60)).padStart(
		2,
		'0'
	)}:${String(adjustedMinutes % 60).padStart(2, '0')}`;
}

function addCategoryPicker(
	container: HTMLElement,
	categories: TimeEntryCategoryOption[],
	selectedCategory: string
): CategoryPickerControl {
	const picker = container.createDiv({ cls: 'control-time-category-picker' });
	const valueInput = picker.createEl('input', {
		attr: { type: 'hidden', name: 'category' },
	});
	let onChange = (): void => {};
	const selected =
		categories.find((category) => category.name === selectedCategory) ??
		categories[0];
	if (!selected) {
		return {
			input: valueInput,
			setValue: (categoryName) => {
				valueInput.value = categoryName;
				onChange();
			},
		onChange: (listener) => {
			onChange = listener;
		},
		};
	}
	valueInput.value = selected.name;

	const listId = `control-time-category-list-${window.crypto.randomUUID()}`;
	const trigger = picker.createEl('button', {
		cls: 'control-time-category-trigger',
		attr: {
			type: 'button',
			role: 'combobox',
			'aria-label': 'Category',
			'aria-haspopup': 'listbox',
			'aria-expanded': 'false',
			'aria-controls': listId,
		},
	});
	const selectedSwatch = trigger.createSpan({
		cls: 'control-time-category-swatch',
	});
	selectedSwatch.style.setProperty(
		'--control-time-category-color',
		selected.color
	);
	const selectedName = trigger.createSpan({
		cls: 'control-time-category-selected-name',
		text: selected.name,
	});
	const chevron = trigger.createSpan({
		cls: 'control-time-category-chevron',
	});
	setIcon(chevron, 'chevron-down');

	const list = picker.createDiv({
		cls: 'control-time-category-options',
		attr: {
			id: listId,
			role: 'listbox',
			'aria-label': 'Categories',
		},
	});
	list.hidden = true;
	const options: HTMLButtonElement[] = [];
	let typeaheadBuffer = '';
	let lastTypeaheadTime = 0;
	const setExpanded = (expanded: boolean, focusSelected = false): void => {
		list.hidden = !expanded;
		trigger.setAttribute('aria-expanded', String(expanded));
		if (expanded && focusSelected) {
			const selectedIndex = categories.findIndex(
				(category) => category.name === valueInput.value
			);
			options[selectedIndex]?.focus();
		}
	};
	const selectCategory = (category: TimeEntryCategoryOption): void => {
		valueInput.value = category.name;
		selectedName.setText(category.name);
		selectedSwatch.style.setProperty(
			'--control-time-category-color',
			category.color
		);
		selectedSwatch.removeClass('control-time-category-swatch-muted');
		for (let index = 0; index < options.length; index += 1) {
			options[index]?.setAttribute(
				'aria-selected',
				String(categories[index]?.name === category.name)
			);
		}
		setExpanded(false);
		trigger.focus();
		onChange();
	};
	const setValue = (categoryName: string): void => {
		const category = categories.find((item) => item.name === categoryName);
		if (category) {
			selectCategory(category);
			return;
		}
		valueInput.value = categoryName;
		selectedName.setText(categoryName);
		selectedSwatch.addClass('control-time-category-swatch-muted');
		for (const option of options) {
			option.setAttribute('aria-selected', 'false');
		}
		onChange();
	};

	for (let index = 0; index < categories.length; index += 1) {
		const category = categories[index];
		if (!category) {
			continue;
		}
		const option = list.createEl('button', {
			cls: 'control-time-category-option',
			attr: {
				type: 'button',
				role: 'option',
				'aria-selected': String(category.name === selected.name),
			},
		});
		options.push(option);
		const swatch = option.createSpan({
			cls: 'control-time-category-swatch',
		});
		swatch.style.setProperty(
			'--control-time-category-color',
			category.color
		);
		option.createSpan({ text: category.name });
		option.addEventListener('click', () => selectCategory(category));
		option.addEventListener('keydown', (event: KeyboardEvent) => {
			const currentIndex = options.indexOf(option);
			let nextIndex: number | undefined;
			if (event.key === 'ArrowDown') {
				nextIndex = (currentIndex + 1) % options.length;
			} else if (event.key === 'ArrowUp') {
				nextIndex =
					(currentIndex - 1 + options.length) % options.length;
			} else if (event.key === 'Home') {
				nextIndex = 0;
			} else if (event.key === 'End') {
				nextIndex = options.length - 1;
			} else if (event.key === 'Escape') {
				setExpanded(false);
				trigger.focus();
			} else if (
				event.key.length === 1 &&
				!event.altKey &&
				!event.ctrlKey &&
				!event.metaKey &&
				(event.key !== ' ' || typeaheadBuffer.length > 0)
			) {
				const now = Date.now();
				const withinWindow = now - lastTypeaheadTime <= 700;
				if (!withinWindow) {
					typeaheadBuffer = '';
				}
				const character = event.key.toLocaleLowerCase();
				const repeatedCharacter =
					withinWindow && typeaheadBuffer === character;
				typeaheadBuffer = repeatedCharacter
					? character
					: `${typeaheadBuffer}${character}`;
				lastTypeaheadTime = now;
				const startIndex = repeatedCharacter
					? (currentIndex + 1) % options.length
					: 0;
				for (let offset = 0; offset < options.length; offset += 1) {
					const candidateIndex =
						(startIndex + offset) % options.length;
					const candidate = categories[candidateIndex];
					if (
						candidate?.name
							.toLocaleLowerCase()
							.startsWith(typeaheadBuffer)
					) {
						nextIndex = candidateIndex;
						break;
					}
				}
				event.preventDefault();
			}
			if (nextIndex !== undefined) {
				event.preventDefault();
				options[nextIndex]?.focus();
			}
		});
	}

	trigger.addEventListener('click', () => {
		setExpanded(list.hidden, list.hidden);
	});
	trigger.addEventListener('keydown', (event: KeyboardEvent) => {
		if (
			event.key === 'ArrowDown' ||
			event.key === 'ArrowUp' ||
			event.key === 'Enter' ||
			event.key === ' '
		) {
			event.preventDefault();
			setExpanded(true, true);
		} else if (event.key === 'Escape') {
			setExpanded(false);
		}
	});
	container.addEventListener('click', (event) => {
		if (event.target instanceof Node && !picker.contains(event.target)) {
			setExpanded(false);
		}
	});
	return {
		input: valueInput,
		setValue,
		onChange: (listener) => {
			onChange = listener;
		},
	};
}

export class ConfirmDeleteTimeEntryModal extends Modal {
	constructor(
		app: App,
		private readonly entry: TimeEntry,
		private readonly onConfirm: (id: string) => Promise<void>
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('control-time-modal');
		this.contentEl.empty();
		this.contentEl.createEl('h2', { text: 'Delete time entry?' });
		this.contentEl.createEl('p', {
			text: `Delete "${this.entry.name}"? This cannot be undone.`,
		});
		const actions = this.contentEl.createDiv({
			cls: 'control-time-form-actions',
		});
		const cancelButton = actions.createEl('button', { text: 'Cancel' });
		cancelButton.addEventListener('click', () => this.close());
		const deleteButton = actions.createEl('button', {
			text: 'Delete',
			cls: 'mod-warning',
		});
		deleteButton.addEventListener('click', () => {
			void this.confirmDelete(deleteButton, actions);
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async confirmDelete(
		button: HTMLButtonElement,
		container: HTMLElement
	): Promise<void> {
		button.disabled = true;
		try {
			await this.onConfirm(this.entry.id);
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

function formatTimeInput(timestamp: string, timeZone: string): string {
	const parts = new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone,
	}).formatToParts(new Date(timestamp));
	const hour = parts.find((part) => part.type === 'hour')?.value;
	const minute = parts.find((part) => part.type === 'minute')?.value;
	if (!hour || !minute) {
		throw new Error('Unable to format the entry time.');
	}
	return `${hour}:${minute}`;
}

export function wallTimeToUtc(
	date: string,
	time: string,
	timeZone: string
): string {
	if (!/^\d{2}:\d{2}$/.test(time)) {
		throw new Error('Enter a valid start and end time.');
	}
	const [year, month, day] = date.split('-').map(Number);
	const [hour, minute] = time.split(':').map(Number);
	if (
		!year ||
		!month ||
		!day ||
		hour === undefined ||
		minute === undefined ||
		hour > 23 ||
		minute > 59
	) {
		throw new Error('Enter a valid start and end time.');
	}
	const targetUtc = Date.UTC(year, month - 1, day, hour, minute);
	let candidate = targetUtc;
	for (let attempt = 0; attempt < 4; attempt += 1) {
		const parts = new Intl.DateTimeFormat('en-GB', {
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23',
			timeZone,
		}).formatToParts(candidate);
		const values = Object.fromEntries(
			parts.map(({ type, value }) => [type, Number(value)])
		);
		const yearValue = values.year;
		const monthValue = values.month;
		const dayValue = values.day;
		const hourValue = values.hour;
		const minuteValue = values.minute;
		if (
			yearValue === undefined ||
			monthValue === undefined ||
			dayValue === undefined ||
			hourValue === undefined ||
			minuteValue === undefined
		) {
			throw new Error('Unable to resolve the local time.');
		}
		const representedUtc = Date.UTC(
			yearValue,
			monthValue - 1,
			dayValue,
			hourValue,
			minuteValue
		);
		const adjustment = targetUtc - representedUtc;
		if (adjustment === 0) {
			return new Date(candidate).toISOString();
		}
		candidate += adjustment;
	}
	throw new Error(
		'That local time does not exist in the selected time zone.'
	);
}
