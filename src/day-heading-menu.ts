import { Menu } from 'obsidian';

const LONG_PRESS_DELAY_MS = 550;
const LONG_PRESS_MOVEMENT_THRESHOLD = 10;
const CONTEXT_MENU_DEDUPLICATION_MS = 1000;

export function registerDayHeadingInteractions(
	element: HTMLElement,
	onSelect: () => void,
	onClearDay: () => void,
	onSaveDayAsTemplate: () => void,
	onInsertFromTemplate: () => void,
	onInsertFromDate: () => void
): void {
	let longPressTimer: number | undefined;
	let pointerId: number | undefined;
	let pointerStart: { x: number; y: number } | undefined;
	let suppressClick = false;
	let lastLongPressMenuAt = 0;

	const clearLongPress = (): void => {
		if (longPressTimer !== undefined) {
			window.clearTimeout(longPressTimer);
			longPressTimer = undefined;
		}
		pointerId = undefined;
		pointerStart = undefined;
	};

	element.addEventListener('pointerdown', (event: PointerEvent) => {
		if (event.button !== 0 || event.pointerType === 'mouse') {
			return;
		}
		clearLongPress();
		suppressClick = false;
		pointerId = event.pointerId;
		pointerStart = { x: event.clientX, y: event.clientY };
		longPressTimer = window.setTimeout(() => {
			if (!pointerStart) {
				return;
			}
			suppressClick = true;
			lastLongPressMenuAt = Date.now();
			showDayOptionsMenu(
				pointerStart.x,
				pointerStart.y,
				onClearDay,
				onSaveDayAsTemplate,
				onInsertFromTemplate,
				onInsertFromDate
			);
		}, LONG_PRESS_DELAY_MS);
	});

	element.addEventListener('pointermove', (event: PointerEvent) => {
		if (
			event.pointerId === pointerId &&
			pointerStart &&
			Math.hypot(
				event.clientX - pointerStart.x,
				event.clientY - pointerStart.y
			) > LONG_PRESS_MOVEMENT_THRESHOLD
		) {
			clearLongPress();
		}
	});

	element.addEventListener('pointerup', (event: PointerEvent) => {
		if (event.pointerId === pointerId) {
			clearLongPress();
		}
	});
	element.addEventListener('pointercancel', clearLongPress);
	element.addEventListener('contextmenu', (event: MouseEvent) => {
		event.preventDefault();
		clearLongPress();
		if (Date.now() - lastLongPressMenuAt < CONTEXT_MENU_DEDUPLICATION_MS) {
			return;
		}
		showDayOptionsMenu(
			event.clientX,
			event.clientY,
			onClearDay,
			onSaveDayAsTemplate,
			onInsertFromTemplate,
			onInsertFromDate
		);
	});
	element.addEventListener('click', () => {
		if (suppressClick) {
			suppressClick = false;
			return;
		}
		onSelect();
	});
}

function showDayOptionsMenu(
	x: number,
	y: number,
	onClearDay: () => void,
	onSaveDayAsTemplate: () => void,
	onInsertFromTemplate: () => void,
	onInsertFromDate: () => void
): void {
	const menu = new Menu();
	for (const option of [
		{
			title: 'Clear all entries for the day',
			onClick: onClearDay,
		},
		{
			title: 'Save this day as template',
			onClick: onSaveDayAsTemplate,
		},
		{
			title: 'Insert time entries from a template',
			onClick: onInsertFromTemplate,
		},
		{
			title: 'Insert time entries from a date',
			onClick: onInsertFromDate,
		},
	]) {
		menu.addItem((item) =>
			item.setTitle(option.title).onClick(option.onClick)
		);
	}
	menu.showAtPosition({ x, y });
}
