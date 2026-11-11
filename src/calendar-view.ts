import { ItemView, Notice, Platform, setIcon, WorkspaceLeaf } from 'obsidian';
import type ControlTimePlugin from './main';
import { ConfirmClearDayModal } from './confirm-clear-day-modal';
import { registerDayHeadingInteractions } from './day-heading-menu';
import { InsertDateModal } from './insert-date-modal';
import { InsertTemplateModal } from './insert-template-modal';
import { SaveDayAsTemplateModal } from './save-day-as-template-modal';
import { TimeEntry } from './time-entry';
import {
	TimeEntryCategoryOption,
	TimeEntryModal,
	wallTimeToUtc,
} from './time-entry-modal';

export const TIME_ENTRY_VIEW_TYPE = 'control-time-entries';
const MINUTES_PER_DAY = 24 * 60;
const MINUTES_PER_HOUR = 60;
const DRAG_SNAP_MINUTES = 15;
const QUICK_ADD_DURATION_MINUTES = MINUTES_PER_HOUR;

type ViewMode = 'day' | 'week' | 'range';

interface ScheduleDay {
	date: string;
	entries: TimeEntry[];
}

interface PositionedEntry {
	entry: TimeEntry;
	startMinute: number;
	durationMinutes: number;
	lane: number;
	laneCount: number;
}

interface DropTarget {
	date: string;
	minute: number;
	endMinute: number;
	track: HTMLElement;
}

type DragMode = 'move' | 'resize-start' | 'resize-end';

export class TimeEntryView extends ItemView {
	private selectedDate = getLocalDate();
	private rangeStartDate = getLocalDate();
	private rangeEndDate = getLocalDate();
	private mode: ViewMode = Platform.isMobile ? 'day' : 'week';
	private longPressTimer?: number;
	private quickAddPreview?: HTMLElement;
	private toolbarEl?: HTMLElement;
	private entriesEl?: HTMLElement;
	private currentTimeInterval?: number;
	private entriesByKey = new Map<
		string,
		{ date: string; entry: TimeEntry }
	>();

	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: ControlTimePlugin
	) {
		super(leaf);
	}

	getViewType(): string {
		return TIME_ENTRY_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'CONTROL Time';
	}

	getIcon(): string {
		return 'calendar-days';
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass('control-time-view');
		const header = this.contentEl.createDiv({
			cls: 'control-time-view-header',
		});
		this.toolbarEl = header.createDiv({ cls: 'control-time-toolbar' });
		this.entriesEl = this.contentEl.createDiv({
			cls: 'control-time-entry-content',
		});
		await this.refresh();
		this.currentTimeInterval = window.setInterval(
			() => this.updateCurrentTimeIndicator(),
			60_000
		);
	}

	async onClose(): Promise<void> {
		this.clearLongPressTimer();
		this.clearQuickAddPreview();
		if (this.currentTimeInterval !== undefined) {
			window.clearInterval(this.currentTimeInterval);
			this.currentTimeInterval = undefined;
		}
		this.contentEl.empty();
	}

	private async refresh(updatedDates?: string[]): Promise<void> {
		if (!this.toolbarEl || !this.entriesEl) {
			return;
		}
		try {
			const schedule = this.entriesEl.querySelector<HTMLElement>(
				'.control-time-schedule'
			);
			if (updatedDates && schedule) {
				const columns = new Map(
					Array.from(
						schedule.querySelectorAll<HTMLElement>(
							'.control-time-day'
						)
					).map((column) => [column.dataset.date, column])
				);
				const visibleDates = [...new Set(updatedDates)].filter((date) =>
					columns.has(date)
				);
				if (visibleDates.length === 0) {
					return;
				}
				const updatedDays = await Promise.all(
					visibleDates.map(async (date) => ({
						date,
						entries: await this.plugin.timeEntries.readDay(date),
					}))
				);
				for (const day of updatedDays) {
					for (const key of this.entriesByKey.keys()) {
						if (key.startsWith(`${day.date}\0`)) {
							this.entriesByKey.delete(key);
						}
					}
					const existingColumn = columns.get(day.date);
					if (existingColumn) {
						const replacement = this.createDayColumn(schedule, day);
						existingColumn.replaceWith(replacement);
					}
				}
				this.updateCurrentTimeIndicator();
				return;
			}

			this.renderToolbar();
			this.clearLongPressTimer();
			this.clearQuickAddPreview();
			this.entriesEl.empty();
			if (this.mode === 'day') {
				const entries = await this.plugin.timeEntries.readDay(
					this.selectedDate
				);
				this.renderSchedule(this.entriesEl, [
					{ date: this.selectedDate, entries },
				]);
				this.updateCurrentTimeIndicator();
				this.scrollToCurrentTime();
				return;
			}

			const { start, end } = this.getVisibleDateRange();
			const dates =
				this.mode === 'week'
					? Array.from({ length: 7 }, (_, index) =>
							addDays(start, index)
					  )
					: getDatesInRange(start, end);
			const entriesByDate = await Promise.all(
				dates.map(async (date) => ({
					date,
					entries: await this.plugin.timeEntries.readDay(date),
				}))
			);
			this.renderSchedule(this.entriesEl, entriesByDate);
			this.updateCurrentTimeIndicator();
			this.scrollToCurrentTime();
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			this.entriesEl.createDiv({
				cls: 'control-time-view-error',
				text: `Could not load time entries: ${message}`,
			});
		}
	}

	private updateCurrentTimeIndicator(): void {
		if (!this.entriesEl) {
			return;
		}
		const now = new Date();
		const today = getLocalDate();
		const minute = now.getHours() * MINUTES_PER_HOUR + now.getMinutes();
		for (const indicator of Array.from(
			this.entriesEl.querySelectorAll<HTMLElement>(
				'.control-time-current-time'
			)
		)) {
			const isToday =
				indicator.parentElement?.parentElement?.dataset.date === today;
			indicator.toggleClass('is-visible', isToday);
			if (!isToday) {
				continue;
			}
			indicator.style.setProperty(
				'--control-time-current-time-top',
				`${minute}px`
			);
			indicator
				.querySelector('.control-time-current-time-label')
				?.setText(formatCurrentTime(now));
		}
	}

	private scrollToCurrentTime(): void {
		if (!this.entriesEl) {
			return;
		}
		const today = getLocalDate();
		const todayColumn = Array.from(
			this.entriesEl.querySelectorAll<HTMLElement>('.control-time-day')
		).find((column) => column.dataset.date === today);
		const scroll = this.entriesEl.querySelector<HTMLElement>(
			'.control-time-schedule-scroll'
		);
		const track = todayColumn?.querySelector<HTMLElement>(
			'.control-time-day-track'
		);
		if (!scroll || !track) {
			return;
		}
		const now = new Date();
		const minute = now.getHours() * MINUTES_PER_HOUR + now.getMinutes();
		scroll.scrollTop = Math.max(
			0,
			track.offsetTop + minute - scroll.clientHeight / 2
		);
	}

	private renderToolbar(): void {
		if (!this.toolbarEl) {
			return;
		}
		this.toolbarEl.empty();
		const navigation = this.toolbarEl.createDiv({
			cls: 'control-time-navigation',
		});
		const visibleRange = this.getVisibleDateRange();
		const rangeLength =
			getDateDifference(visibleRange.start, visibleRange.end) + 1;
		const shift = (direction: number): void => {
			if (this.mode === 'range') {
				this.rangeStartDate = addDays(
					this.rangeStartDate,
					direction * rangeLength
				);
				this.rangeEndDate = addDays(
					this.rangeEndDate,
					direction * rangeLength
				);
				this.selectedDate = this.rangeStartDate;
			} else {
				this.selectedDate = addDays(
					this.selectedDate,
					direction * (this.mode === 'day' ? 1 : 7)
				);
			}
			void this.refresh();
		};
		this.addIconButton(navigation, 'chevron-left', 'Previous period', () =>
			shift(-1)
		);
		const todayButton = navigation.createEl('button', {
			cls: 'control-time-today-button',
			text: 'Today',
			attr: { type: 'button' },
		});
		todayButton.addEventListener('click', () => {
			const today = getLocalDate();
			if (this.mode === 'range') {
				this.rangeStartDate = today;
				this.rangeEndDate = addDays(today, rangeLength - 1);
				this.selectedDate = today;
			} else {
				this.selectedDate = today;
			}
			void this.refresh();
		});
		this.addIconButton(navigation, 'chevron-right', 'Next period', () => {
			shift(1);
		});

		const modeControl = this.toolbarEl.createDiv({
			cls: 'control-time-mode-control',
			attr: { role: 'group', 'aria-label': 'View mode' },
		});
		for (const mode of ['day', 'week', 'range'] as const) {
			const button = modeControl.createEl('button', {
				text:
					mode === 'range'
						? 'Range'
						: mode === 'day'
						? 'Day'
						: 'Week',
				attr: {
					type: 'button',
					'aria-pressed': String(this.mode === mode),
				},
			});
			button.toggleClass('is-active', this.mode === mode);
			button.addEventListener('click', () => {
				if (mode === 'range' && this.mode !== 'range') {
					const range = this.getVisibleDateRange();
					this.rangeStartDate = range.start;
					this.rangeEndDate = range.end;
				}
				this.mode = mode;
				void this.refresh();
			});
		}

		if (this.mode === 'range') {
			const dateRange = this.toolbarEl.createDiv({
				cls: 'control-time-date-range',
			});
			const dateFields = [
				['Start date', visibleRange.start, 'start'],
				['End date', visibleRange.end, 'end'],
			] as const;
			for (const [
				index,
				[label, value, endpoint],
			] of dateFields.entries()) {
				if (index > 0) {
					dateRange.createSpan({
						cls: 'control-time-date-range-separator',
						text: '→',
						attr: { 'aria-hidden': 'true' },
					});
				}
				const input = dateRange.createEl('input', {
					attr: {
						type: 'date',
						'aria-label': label,
						value,
					},
				});
				input.addEventListener('change', () => {
					if (!input.value) {
						return;
					}
					this.rangeStartDate =
						endpoint === 'start' ? input.value : visibleRange.start;
					this.rangeEndDate =
						endpoint === 'end' ? input.value : visibleRange.end;
					if (this.rangeStartDate > this.rangeEndDate) {
						if (endpoint === 'start') {
							this.rangeEndDate = this.rangeStartDate;
						} else {
							this.rangeStartDate = this.rangeEndDate;
						}
					}
					this.selectedDate = this.rangeStartDate;
					void this.refresh();
				});
			}
		}
	}

	private getVisibleDateRange(): { start: string; end: string } {
		if (this.mode === 'day') {
			return { start: this.selectedDate, end: this.selectedDate };
		}
		if (this.mode === 'week') {
			const start = getWeekStart(this.selectedDate);
			return { start, end: addDays(start, 6) };
		}
		return { start: this.rangeStartDate, end: this.rangeEndDate };
	}

	private createDayColumn(
		parent: HTMLElement,
		day: ScheduleDay
	): HTMLElement {
		const column = parent.createDiv({ cls: 'control-time-day' });
		column.dataset.date = day.date;
		const header = column.createDiv({ cls: 'control-time-day-header' });
		const isToday = day.date === getLocalDate();
		header.toggleClass('is-today', isToday);
		const totalDuration = formatDuration(getTotalDuration(day.entries));
		const dayTitle = header.createEl('button', {
			cls: 'control-time-day-title',
			attr: {
				type: 'button',
				'aria-label': `${formatDate(day.date, {
					weekday: 'long',
					month: 'long',
					day: 'numeric',
					year: 'numeric',
				})}, total ${totalDuration}`,
			},
		});
		dayTitle.createSpan({
			cls: 'control-time-day-weekday',
			text: formatDate(day.date, { weekday: 'short' }),
		});
		dayTitle.createSpan({
			cls: 'control-time-day-date',
			text: `${formatDate(day.date, { day: 'numeric' })} ${formatDate(
				day.date,
				{
					month: 'short',
				}
			)}`,
		});
		dayTitle.createSpan({
			cls: 'control-time-day-total',
			text: totalDuration,
		});
		registerDayHeadingInteractions(
			dayTitle,
			() => {
				this.selectedDate = day.date;
				this.mode = 'day';
				void this.refresh();
			},
			() => this.openClearDayConfirmation(day.date),
			() => this.openSaveDayAsTemplate(day.date),
			() => this.openInsertTemplate(day.date),
			() => this.openInsertFromDate(day.date)
		);
		const track = column.createDiv({ cls: 'control-time-day-track' });
		track
			.createDiv({
				cls: 'control-time-current-time',
				attr: { 'aria-hidden': 'true' },
			})
			.createSpan({ cls: 'control-time-current-time-label' });
		for (const entry of day.entries) {
			this.entriesByKey.set(`${day.date}\0${entry.id}`, {
				date: day.date,
				entry,
			});
		}
		for (const positioned of layoutEntries(day.entries)) {
			this.renderPositionedEntry(track, day.date, positioned);
		}
		return column;
	}

	private renderSchedule(container: HTMLElement, days: ScheduleDay[]): void {
		const scroll = container.createDiv({
			cls: 'control-time-schedule-scroll',
		});
		const schedule = scroll.createDiv({ cls: 'control-time-schedule' });
		schedule.style.setProperty(
			'--control-time-day-count',
			String(days.length)
		);
		const timeRail = schedule.createDiv({ cls: 'control-time-time-rail' });
		timeRail
			.createDiv({
				cls: 'control-time-time-rail-header',
			})
			.createSpan({
				cls: 'control-time-time-zone',
				text: formatTimeZone(new Date()),
			});
		for (let hour = 0; hour < 24; hour += 1) {
			timeRail.createDiv({
				cls: 'control-time-hour-label',
				text: formatHour(hour),
			});
		}
		this.entriesByKey.clear();
		for (const day of days) {
			this.createDayColumn(schedule, day);
		}

		let activeDrag:
			| {
					pointerId: number;
					date: string;
					entry: TimeEntry;
					card: HTMLElement;
					mode: DragMode;
					grabOffset: number;
					originalStartMinute: number;
					originalEndMinute: number;
					startX: number;
					startY: number;
					started: boolean;
					previewTop: number;
					previewHeight: number;
					previewColor: string;
					target?: DropTarget;
			  }
			| undefined;
		let pendingEmptyPress:
			| {
					pointerId: number;
					date: string;
					track: HTMLElement;
					minute: number;
					startX: number;
					startY: number;
					triggered: boolean;
					timer: number;
			  }
			| undefined;
		const clearPendingEmptyPress = (): void => {
			if (pendingEmptyPress) {
				window.clearTimeout(pendingEmptyPress.timer);
				pendingEmptyPress = undefined;
			}
			this.clearLongPressTimer();
		};

		const clearDropTargets = (): void => {
			for (const track of Array.from(
				schedule.querySelectorAll<HTMLElement>(
					'.control-time-day-track'
				)
			)) {
				track.removeClass('is-drop-target');
				track.style.removeProperty('--control-time-drop-top');
				track.style.removeProperty('--control-time-drop-height');
				track.style.removeProperty('--control-time-drop-color');
			}
		};
		const updateDropTarget = (event: PointerEvent): void => {
			if (!activeDrag) {
				return;
			}
			clearDropTargets();
			const columns = Array.from(
				schedule.querySelectorAll<HTMLElement>('.control-time-day')
			);
			for (const column of columns) {
				const rect = column.getBoundingClientRect();
				if (event.clientX < rect.left || event.clientX > rect.right) {
					continue;
				}
				const track = column.querySelector<HTMLElement>(
					'.control-time-day-track'
				);
				if (!track) {
					continue;
				}
				const trackRect = track.getBoundingClientRect();
				if (
					event.clientY < trackRect.top ||
					event.clientY > trackRect.bottom
				) {
					continue;
				}
				const date = column.dataset.date;
				if (
					!date ||
					(activeDrag.mode !== 'move' && date !== activeDrag.date)
				) {
					continue;
				}
				const pointerMinute = Math.floor(
					(event.clientY - trackRect.top) / 1
				);
				const snappedMinute =
					Math.round(
						(pointerMinute - activeDrag.grabOffset) /
							DRAG_SNAP_MINUTES
					) * DRAG_SNAP_MINUTES;
				let topMinute: number;
				let endMinute: number;
				if (activeDrag.mode === 'resize-start') {
					topMinute = Math.max(
						0,
						Math.min(
							activeDrag.originalEndMinute - DRAG_SNAP_MINUTES,
							snappedMinute
						)
					);
					endMinute = activeDrag.originalEndMinute;
				} else if (activeDrag.mode === 'resize-end') {
					topMinute = activeDrag.originalStartMinute;
					endMinute = Math.max(
						topMinute + DRAG_SNAP_MINUTES,
						Math.min(MINUTES_PER_DAY - 1, snappedMinute)
					);
				} else {
					topMinute = Math.max(
						0,
						Math.min(
							MINUTES_PER_DAY - activeDrag.previewHeight,
							pointerMinute - activeDrag.grabOffset
						)
					);
					endMinute = topMinute + activeDrag.previewHeight;
				}
				activeDrag.previewTop = topMinute;
				activeDrag.previewHeight = endMinute - topMinute;
				track.addClass('is-drop-target');
				track.style.setProperty(
					'--control-time-drop-top',
					`${topMinute}px`
				);
				track.style.setProperty(
					'--control-time-drop-height',
					`${activeDrag.previewHeight}px`
				);
				track.style.setProperty(
					'--control-time-drop-color',
					activeDrag.previewColor
				);
				activeDrag.target = {
					date,
					minute: topMinute,
					endMinute,
					track,
				};
				return;
			}
			activeDrag.target = undefined;
		};
		const finishDrag = (cancelled: boolean): void => {
			if (!activeDrag) {
				return;
			}
			const drag = activeDrag;
			activeDrag = undefined;
			drag.card.removeClass('is-dragging');
			clearDropTargets();
			if (schedule.hasPointerCapture(drag.pointerId)) {
				schedule.releasePointerCapture(drag.pointerId);
			}
			if (cancelled) {
				return;
			}
			if (!drag.started) {
				this.openEntryEditor(drag.date, drag.entry);
				return;
			}
			if (drag.target) {
				if (drag.mode === 'move') {
					void this.moveEntry(
						drag.date,
						drag.entry.id,
						drag.target.date,
						drag.target.minute
					);
				} else {
					void this.resizeEntry(
						drag.date,
						drag.entry.id,
						drag.target.minute,
						drag.target.endMinute
					);
				}
			}
		};

		schedule.addEventListener('pointerdown', (event: PointerEvent) => {
			if (event.button !== 0 || !(event.target instanceof Element)) {
				return;
			}
			if (event.target.closest('.control-time-quick-add-preview')) {
				return;
			}
			this.clearQuickAddPreview();
			const emptyTrack = event.target.closest<HTMLElement>(
				'.control-time-day-track'
			);
			const entryUnderPointer = event.target.closest(
				'.control-time-entry'
			);
			if (emptyTrack && !entryUnderPointer) {
				const date =
					emptyTrack.closest<HTMLElement>('.control-time-day')
						?.dataset.date;
				if (!date) {
					return;
				}
				clearPendingEmptyPress();
				const rect = emptyTrack.getBoundingClientRect();
				const requestedMinute =
					Math.round((event.clientY - rect.top) / DRAG_SNAP_MINUTES) *
					DRAG_SNAP_MINUTES;
				const minute = Math.max(
					0,
					Math.min(
						Math.floor(
							(MINUTES_PER_DAY - QUICK_ADD_DURATION_MINUTES - 1) /
								DRAG_SNAP_MINUTES
						) * DRAG_SNAP_MINUTES,
						requestedMinute
					)
				);
				const press = {
					pointerId: event.pointerId,
					date,
					track: emptyTrack,
					minute,
					startX: event.clientX,
					startY: event.clientY,
					triggered: false,
					timer: 0,
				};
				press.timer = window.setTimeout(() => {
					if (pendingEmptyPress !== press) {
						return;
					}
					press.triggered = true;
					this.longPressTimer = undefined;
					this.showQuickAddPreview(
						press.track,
						press.date,
						press.minute
					);
				}, 520);
				pendingEmptyPress = press;
				this.longPressTimer = press.timer;
				return;
			}
			const handle = event.target.closest<HTMLElement>(
				'.control-time-entry-resize-handle'
			);
			const card =
				handle?.closest<HTMLElement>('.control-time-entry') ??
				event.target.closest<HTMLElement>('.control-time-entry');
			if (!card || (!handle && event.target.closest('button'))) {
				return;
			}
			const date = card.dataset.date;
			const id = card.dataset.entryId;
			if (!date || !id) {
				return;
			}
			const savedEntry = this.entriesByKey.get(`${date}\0${id}`);
			if (!savedEntry) {
				return;
			}
			const cardRect = card.getBoundingClientRect();
			const edge =
				event.pointerType === 'touch' && handle
					? Math.abs(event.clientY - cardRect.top) <=
					  Math.abs(event.clientY - cardRect.bottom)
						? 'start'
						: 'end'
					: handle?.dataset.edge;
			const mode: DragMode =
				edge === 'start'
					? 'resize-start'
					: edge === 'end'
					? 'resize-end'
					: 'move';
			const originalStartMinute = getMinuteOfDay(
				savedEntry.entry.startUtc,
				savedEntry.entry.timeZone
			);
			const originalEndMinute =
				originalStartMinute +
				Math.round(
					(Date.parse(savedEntry.entry.endUtc) -
						Date.parse(savedEntry.entry.startUtc)) /
						60000
				);
			const originalEdgeY =
				mode === 'resize-start'
					? cardRect.top
					: mode === 'resize-end'
					? cardRect.bottom
					: cardRect.top;
			activeDrag = {
				pointerId: event.pointerId,
				date,
				entry: savedEntry.entry,
				card,
				mode,
				grabOffset: event.clientY - originalEdgeY,
				originalStartMinute,
				originalEndMinute,
				startX: event.clientX,
				startY: event.clientY,
				started: false,
				previewTop: originalStartMinute,
				previewHeight: cardRect.height,
				previewColor:
					card.style.getPropertyValue(
						'--control-time-category-color'
					) || 'var(--interactive-accent)',
			};
			event.preventDefault();
			schedule.setPointerCapture(event.pointerId);
		});
		schedule.addEventListener('pointermove', (event: PointerEvent) => {
			if (
				pendingEmptyPress &&
				event.pointerId === pendingEmptyPress.pointerId
			) {
				if (
					Math.hypot(
						event.clientX - pendingEmptyPress.startX,
						event.clientY - pendingEmptyPress.startY
					) > 10
				) {
					clearPendingEmptyPress();
					this.clearQuickAddPreview();
				}
				return;
			}
			if (!activeDrag || event.pointerId !== activeDrag.pointerId) {
				return;
			}
			if (
				!activeDrag.started &&
				Math.hypot(
					event.clientX - activeDrag.startX,
					event.clientY - activeDrag.startY
				) < 8
			) {
				return;
			}
			activeDrag.started = true;
			activeDrag.card.addClass('is-dragging');
			const bounds = scroll.getBoundingClientRect();
			if (event.clientX < bounds.left + 32) {
				scroll.scrollLeft -= 18;
			} else if (event.clientX > bounds.right - 32) {
				scroll.scrollLeft += 18;
			}
			if (event.clientY < bounds.top + 32) {
				scroll.scrollTop -= 18;
			} else if (event.clientY > bounds.bottom - 32) {
				scroll.scrollTop += 18;
			}
			updateDropTarget(event);
		});
		schedule.addEventListener('pointerup', (event: PointerEvent) => {
			if (
				pendingEmptyPress &&
				event.pointerId === pendingEmptyPress.pointerId
			) {
				const press = pendingEmptyPress;
				clearPendingEmptyPress();
				if (press.triggered) {
					this.clearQuickAddPreview();
					this.openNewEntry(press.date, press.minute);
				}
			}
			if (activeDrag && event.pointerId === activeDrag.pointerId) {
				if (activeDrag.started) {
					updateDropTarget(event);
				}
				finishDrag(false);
			}
		});
		schedule.addEventListener('pointercancel', (event: PointerEvent) => {
			if (
				pendingEmptyPress &&
				event.pointerId === pendingEmptyPress.pointerId
			) {
				clearPendingEmptyPress();
				this.clearQuickAddPreview();
			}
			finishDrag(true);
		});
		schedule.addEventListener('keydown', (event: KeyboardEvent) => {
			if (!(event.target instanceof Element)) {
				return;
			}
			const handle = event.target.closest<HTMLElement>(
				'.control-time-entry-resize-handle'
			);
			const card = event.target.closest<HTMLElement>(
				'.control-time-entry'
			);
			if (!card?.dataset.date || !card.dataset.entryId) {
				return;
			}
			const savedEntry = this.entriesByKey.get(
				`${card.dataset.date}\0${card.dataset.entryId}`
			);
			if (
				savedEntry &&
				handle &&
				(event.key === 'ArrowUp' || event.key === 'ArrowDown')
			) {
				event.preventDefault();
				const startMinute = getMinuteOfDay(
					savedEntry.entry.startUtc,
					savedEntry.entry.timeZone
				);
				const endMinute =
					startMinute +
					Math.round(
						(Date.parse(savedEntry.entry.endUtc) -
							Date.parse(savedEntry.entry.startUtc)) /
							60000
					);
				const delta =
					event.key === 'ArrowUp'
						? -DRAG_SNAP_MINUTES
						: DRAG_SNAP_MINUTES;
				const nextStart =
					handle.dataset.edge === 'start'
						? Math.max(
								0,
								Math.min(
									endMinute - DRAG_SNAP_MINUTES,
									startMinute + delta
								)
						  )
						: startMinute;
				const nextEnd =
					handle.dataset.edge === 'end'
						? Math.max(
								startMinute + DRAG_SNAP_MINUTES,
								Math.min(MINUTES_PER_DAY - 1, endMinute + delta)
						  )
						: endMinute;
				void this.resizeEntry(
					card.dataset.date,
					card.dataset.entryId,
					nextStart,
					nextEnd
				);
				return;
			}
			if (savedEntry && (event.key === 'Enter' || event.key === ' ')) {
				event.preventDefault();
				this.openEntryEditor(savedEntry.date, savedEntry.entry);
			}
		});
	}

	private renderPositionedEntry(
		track: HTMLElement,
		date: string,
		positioned: PositionedEntry
	): void {
		const { entry, startMinute, durationMinutes, lane, laneCount } =
			positioned;
		const category = this.plugin.settings.categories.find(
			(item) => item.name === entry.category
		);
		const card = track.createDiv({ cls: 'control-time-entry' });
		card.dataset.date = date;
		card.dataset.entryId = entry.id;
		card.setAttribute('role', 'group');
		card.setAttribute('tabindex', '0');
		card.setAttribute(
			'aria-label',
			`${entry.name}, ${entry.category}, ${formatDuration(
				durationMinutes
			)}, ${formatTime(entry.startUtc, entry.timeZone)} to ${formatTime(
				entry.endUtc,
				entry.timeZone
			)}. Drag to move or drag either edge to resize. Select to edit.`
		);
		card.title = `${entry.name} / ${entry.category} / ${formatDuration(
			durationMinutes
		)}`;
		card.style.top = `${startMinute}px`;
		card.style.height = `${durationMinutes}px`;
		card.style.left = `${(lane / laneCount) * 100}%`;
		card.style.width = `${100 / laneCount}%`;
		card.style.setProperty(
			'--control-time-category-color',
			category?.color ?? 'var(--interactive-accent)'
		);
		if (durationMinutes < 45) {
			card.addClass('is-compact');
		}
		if (durationMinutes < 30) {
			card.addClass('is-duration-only');
		}
		card.createDiv({ cls: 'control-time-entry-name', text: entry.name });
		if (durationMinutes >= 45) {
			card.createDiv({
				cls: 'control-time-entry-category',
				text: entry.category,
			});
		}
		card.createDiv({
			cls: 'control-time-entry-duration',
			text: formatDuration(durationMinutes),
		});
		const startMinuteValue = startMinute;
		const endMinuteValue = startMinute + durationMinutes;
		const startHandle = card.createDiv({
			cls: 'control-time-entry-resize-handle is-start',
			attr: {
				role: 'slider',
				tabindex: '0',
				'aria-label': 'Adjust entry start time',
				'aria-orientation': 'vertical',
				'aria-valuemin': '0',
				'aria-valuemax': String(
					Math.max(0, endMinuteValue - DRAG_SNAP_MINUTES)
				),
				'aria-valuenow': String(startMinuteValue),
				'aria-valuetext': formatClockTime(startMinuteValue),
			},
		});
		startHandle.dataset.edge = 'start';
		const endHandle = card.createDiv({
			cls: 'control-time-entry-resize-handle is-end',
			attr: {
				role: 'slider',
				tabindex: '0',
				'aria-label': 'Adjust entry end time',
				'aria-orientation': 'vertical',
				'aria-valuemin': String(startMinuteValue + DRAG_SNAP_MINUTES),
				'aria-valuemax': String(MINUTES_PER_DAY - 1),
				'aria-valuenow': String(endMinuteValue),
				'aria-valuetext': formatClockTime(endMinuteValue),
			},
		});
		endHandle.dataset.edge = 'end';
	}

	private async resizeEntry(
		date: string,
		id: string,
		startMinute: number,
		endMinute: number
	): Promise<void> {
		try {
			if (
				startMinute < 0 ||
				endMinute >= MINUTES_PER_DAY ||
				endMinute - startMinute < DRAG_SNAP_MINUTES
			) {
				throw new Error(
					'Entries must stay within the day and last at least 15 minutes.'
				);
			}
			const entries = await this.plugin.timeEntries.readDay(date);
			const entry = entries.find((item) => item.id === id);
			if (!entry) {
				throw new Error('This entry is no longer in the selected day.');
			}
			const currentStartMinute = getMinuteOfDay(
				entry.startUtc,
				entry.timeZone
			);
			const currentEndMinute =
				currentStartMinute +
				Math.round(
					(Date.parse(entry.endUtc) - Date.parse(entry.startUtc)) /
						60000
				);
			const updatedEntry: TimeEntry = {
				...entry,
				startUtc:
					startMinute === currentStartMinute
						? entry.startUtc
						: wallTimeToUtc(
								date,
								formatClockTime(startMinute),
								entry.timeZone
						  ),
				endUtc:
					endMinute === currentEndMinute
						? entry.endUtc
						: wallTimeToUtc(
								date,
								formatClockTime(endMinute),
								entry.timeZone
						  ),
			};
			await this.plugin.timeEntries.writeDay(
				date,
				entries.map((item) => (item.id === id ? updatedEntry : item))
			);
			new Notice(
				`Updated duration to ${formatDuration(
					endMinute - startMinute
				)}.`
			);
			await this.refresh([date]);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			new Notice(`Could not resize time entry: ${message}`);
			await this.refresh([date]);
		}
	}

	private showQuickAddPreview(
		track: HTMLElement,
		date: string,
		startMinute: number
	): void {
		this.clearQuickAddPreview();
		const preview = track.createEl('button', {
			cls: 'control-time-quick-add-preview',
			attr: {
				type: 'button',
				'aria-label': `Add a one-hour entry on ${date} starting at ${formatClockTime(
					startMinute
				)}`,
				title: 'Add a one-hour entry here',
			},
		});
		preview.style.top = `${startMinute}px`;
		preview.style.height = `${QUICK_ADD_DURATION_MINUTES}px`;
		setIcon(preview, 'plus');
		preview.createSpan({
			text: `Add 1h / ${formatClockTime(startMinute)}`,
		});
		preview.addEventListener('click', (event) => {
			event.stopPropagation();
			this.clearQuickAddPreview();
			this.openNewEntry(date, startMinute);
		});
		this.quickAddPreview = preview;
	}

	private clearQuickAddPreview(): void {
		this.quickAddPreview?.remove();
		this.quickAddPreview = undefined;
	}

	private clearLongPressTimer(): void {
		if (this.longPressTimer !== undefined) {
			window.clearTimeout(this.longPressTimer);
			this.longPressTimer = undefined;
		}
	}

	private async moveEntry(
		sourceDate: string,
		id: string,
		targetDate: string,
		requestedMinute: number
	): Promise<void> {
		try {
			const sourceEntries = await this.plugin.timeEntries.readDay(
				sourceDate
			);
			const entry = sourceEntries.find((item) => item.id === id);
			if (!entry) {
				throw new Error('This entry is no longer in the selected day.');
			}
			const durationMs =
				Date.parse(entry.endUtc) - Date.parse(entry.startUtc);
			const durationMinutes = Math.ceil(durationMs / 60000);
			const latestStart = Math.max(0, MINUTES_PER_DAY - durationMinutes);
			const snappedMinute =
				Math.round(requestedMinute / DRAG_SNAP_MINUTES) *
				DRAG_SNAP_MINUTES;
			const startMinute = Math.min(
				Math.floor(latestStart / DRAG_SNAP_MINUTES) * DRAG_SNAP_MINUTES,
				Math.max(0, snappedMinute)
			);
			const startTime = `${String(Math.floor(startMinute / 60)).padStart(
				2,
				'0'
			)}:${String(startMinute % 60).padStart(2, '0')}`;
			const startUtc = wallTimeToUtc(
				targetDate,
				startTime,
				entry.timeZone
			);
			const updatedEntry: TimeEntry = {
				...entry,
				startUtc,
				endUtc: new Date(
					Date.parse(startUtc) + durationMs
				).toISOString(),
			};

			if (sourceDate === targetDate) {
				await this.plugin.timeEntries.writeDay(
					sourceDate,
					sourceEntries.map((item) =>
						item.id === id ? updatedEntry : item
					)
				);
			} else {
				const targetEntries = await this.plugin.timeEntries.readDay(
					targetDate
				);
				if (targetEntries.some((item) => item.id === id)) {
					throw new Error(
						'An entry with this ID already exists on that day.'
					);
				}
				await this.plugin.timeEntries.writeDay(targetDate, [
					...targetEntries,
					updatedEntry,
				]);
				try {
					await this.plugin.timeEntries.writeDay(
						sourceDate,
						sourceEntries.filter((item) => item.id !== id)
					);
				} catch (error) {
					await this.plugin.timeEntries.writeDay(
						targetDate,
						targetEntries
					);
					throw error;
				}
			}
			new Notice(`Moved entry to ${targetDate} at ${startTime}.`);
			await this.refresh([sourceDate, targetDate]);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			new Notice(`Could not move time entry: ${message}`);
			await this.refresh([sourceDate, targetDate]);
		}
	}

	private openNewEntry(date: string, startMinute?: number): void {
		const categories = this.getCategoryOptions();
		const startTime =
			startMinute === undefined
				? undefined
				: formatClockTime(startMinute);
		const endTime =
			startMinute === undefined
				? undefined
				: formatClockTime(startMinute + QUICK_ADD_DURATION_MINUTES);
		new TimeEntryModal(
			this.app,
			date,
			categories,
			undefined,
			(targetDate, entry) => this.saveEntry(date, targetDate, entry),
			undefined,
			startTime,
			endTime,
			(targetDate) =>
				this.plugin.timeEntries.getRecentSuggestions(targetDate),
			(categoryName, targetDate) =>
				this.plugin.timeEntries.getCategoryDurationForWeek(
					categoryName,
					targetDate
				)
		).open();
	}

	private openEntryEditor(date: string, entry: TimeEntry): void {
		const categories = this.getCategoryOptions(entry.category);
		new TimeEntryModal(
			this.app,
			date,
			categories,
			entry,
			(targetDate, updatedEntry) =>
				this.saveEntry(date, targetDate, updatedEntry),
			(id) => this.deleteEntry(date, id)
		).open();
	}

	private getCategoryOptions(
		currentCategory?: string
	): TimeEntryCategoryOption[] {
		return [...this.plugin.settings.categories]
			.sort((left, right) => left.sortOrder - right.sortOrder)
			.filter(
				(category) =>
					category.active || category.name === currentCategory
			)
			.map(({ name, color, weeklyBudgetHours }) => ({
				name,
				color,
				weeklyBudgetHours,
			}));
	}

	private async saveEntry(
		sourceDate: string,
		targetDate: string,
		entry: TimeEntry
	): Promise<void> {
		if (sourceDate === targetDate) {
			const entries = await this.plugin.timeEntries.readDay(sourceDate);
			const existingIndex = entries.findIndex(
				(item) => item.id === entry.id
			);
			if (existingIndex < 0) {
				entries.push(entry);
			} else {
				entries[existingIndex] = entry;
			}
			await this.plugin.timeEntries.writeDay(sourceDate, entries);
		} else {
			const [sourceEntries, targetEntries] = await Promise.all([
				this.plugin.timeEntries.readDay(sourceDate),
				this.plugin.timeEntries.readDay(targetDate),
			]);
			if (targetEntries.some((item) => item.id === entry.id)) {
				throw new Error(
					'An entry with this ID already exists on that day.'
				);
			}
			await this.plugin.timeEntries.writeDay(targetDate, [
				...targetEntries,
				entry,
			]);
			if (sourceEntries.some((item) => item.id === entry.id)) {
				try {
					await this.plugin.timeEntries.writeDay(
						sourceDate,
						sourceEntries.filter((item) => item.id !== entry.id)
					);
				} catch (error) {
					await this.plugin.timeEntries.writeDay(
						targetDate,
						targetEntries
					);
					throw error;
				}
			}
		}
		new Notice('Time entry saved.');
		await this.refresh([sourceDate, targetDate]);
	}

	private async deleteEntry(date: string, id: string): Promise<void> {
		const entries = await this.plugin.timeEntries.readDay(date);
		await this.plugin.timeEntries.writeDay(
			date,
			entries.filter((entry) => entry.id !== id)
		);
		new Notice('Time entry deleted.');
		await this.refresh([date]);
	}

	private openClearDayConfirmation(date: string): void {
		new ConfirmClearDayModal(this.app, date, async () => {
			const entries = await this.plugin.timeEntries.readDay(date);
			if (entries.length === 0) {
				new Notice('There are no time entries to clear.');
				return;
			}
			await this.plugin.timeEntries.writeDay(date, []);
			new Notice('All time entries for the day were cleared.');
			await this.refresh([date]);
		}).open();
	}

	private openSaveDayAsTemplate(date: string): void {
		new SaveDayAsTemplateModal(this.app, date, async (templateName) => {
			const entries = await this.plugin.timeEntries.readDay(date);
			await this.plugin.timeEntries.writeTemplate(
				templateName,
				date,
				entries
			);
			new Notice(`Saved "${templateName}" as a template.`);
		}).open();
	}

	private openInsertTemplate(date: string): void {
		new InsertTemplateModal(
			this.app,
			this.plugin.timeEntries,
			this.plugin.settings.categories,
			date,
			async (template) => {
				const existingEntries = await this.plugin.timeEntries.readDay(
					date
				);
				const copiedEntries = copyEntriesToDate(template.entries, date);
				await this.plugin.timeEntries.writeDay(date, [
					...existingEntries,
					...copiedEntries,
				]);
				new Notice(
					`Inserted ${copiedEntries.length} time entries from "${template.name}".`
				);
				await this.refresh([date]);
			}
		).open();
	}

	private openInsertFromDate(date: string): void {
		new InsertDateModal(
			this.app,
			this.plugin.timeEntries,
			date,
			async (sourceDate, sourceEntries) => {
				const existingEntries = await this.plugin.timeEntries.readDay(
					date
				);
				const copiedEntries = copyEntriesToDate(sourceEntries, date);
				await this.plugin.timeEntries.writeDay(date, [
					...existingEntries,
					...copiedEntries,
				]);
				new Notice(
					`Inserted ${copiedEntries.length} time entries from ${sourceDate}.`
				);
				await this.refresh([date]);
			}
		).open();
	}

	private addIconButton(
		container: HTMLElement,
		icon: string,
		label: string,
		onClick: () => void
	): HTMLButtonElement {
		const button = container.createEl('button', {
			cls: 'control-time-icon-button',
			attr: { type: 'button', 'aria-label': label, title: label },
		});
		setIcon(button, icon);
		button.addEventListener('click', onClick);
		return button;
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

function addDays(date: string, count: number): string {
	const value = new Date(`${date}T00:00:00.000Z`);
	value.setUTCDate(value.getUTCDate() + count);
	return value.toISOString().slice(0, 10);
}

function getDateDifference(start: string, end: string): number {
	return (
		(Date.parse(`${end}T00:00:00.000Z`) -
			Date.parse(`${start}T00:00:00.000Z`)) /
		86400000
	);
}

function getDatesInRange(start: string, end: string): string[] {
	return Array.from(
		{ length: getDateDifference(start, end) + 1 },
		(_, index) => addDays(start, index)
	);
}

function getWeekStart(date: string): string {
	const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
	return addDays(date, -((day + 6) % 7));
}

function formatHour(hour: number): string {
	return `${hour % 12 || 12} ${hour < 12 ? 'AM' : 'PM'}`;
}

function formatTimeZone(date: Date): string {
	return (
		new Intl.DateTimeFormat(undefined, { timeZoneName: 'short' })
			.formatToParts(date)
			.find((part) => part.type === 'timeZoneName')?.value ?? 'Local'
	);
}

function formatCurrentTime(date: Date): string {
	return new Intl.DateTimeFormat(undefined, {
		hour: '2-digit',
		minute: '2-digit',
	}).format(date);
}

function layoutEntries(entries: TimeEntry[]): PositionedEntry[] {
	const timedEntries = entries
		.map((entry) => ({
			entry,
			startMinute: getMinuteOfDay(entry.startUtc, entry.timeZone),
			durationMinutes: Math.max(
				1,
				Math.round(
					(Date.parse(entry.endUtc) - Date.parse(entry.startUtc)) /
						60000
				)
			),
		}))
		.sort((left, right) => left.startMinute - right.startMinute);
	const positionedEntries: PositionedEntry[] = [];
	let overlapGroup: typeof timedEntries = [];
	let overlapGroupEnd = 0;
	for (const timedEntry of timedEntries) {
		if (
			overlapGroup.length > 0 &&
			timedEntry.startMinute >= overlapGroupEnd
		) {
			positionedEntries.push(...assignOverlapLanes(overlapGroup));
			overlapGroup = [];
			overlapGroupEnd = 0;
		}
		overlapGroup.push(timedEntry);
		overlapGroupEnd = Math.max(
			overlapGroupEnd,
			timedEntry.startMinute + timedEntry.durationMinutes
		);
	}
	positionedEntries.push(...assignOverlapLanes(overlapGroup));
	return positionedEntries;
}

function assignOverlapLanes(
	entries: Array<{
		entry: TimeEntry;
		startMinute: number;
		durationMinutes: number;
	}>
): PositionedEntry[] {
	const laneEnds: number[] = [];
	const assignments = entries.map((timedEntry) => {
		let lane = laneEnds.findIndex(
			(laneEnd) => laneEnd <= timedEntry.startMinute
		);
		if (lane < 0) {
			lane = laneEnds.length;
		}
		laneEnds[lane] = timedEntry.startMinute + timedEntry.durationMinutes;
		return { ...timedEntry, lane };
	});
	return assignments.map((assignment) => ({
		...assignment,
		laneCount: laneEnds.length,
	}));
}

function getMinuteOfDay(timestamp: string, timeZone: string): number {
	const parts = new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone,
	}).formatToParts(new Date(timestamp));
	const hour = Number(parts.find((part) => part.type === 'hour')?.value);
	const minute = Number(parts.find((part) => part.type === 'minute')?.value);
	if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
		throw new Error('Unable to determine the entry time.');
	}
	return hour * MINUTES_PER_HOUR + minute;
}

function copyEntriesToDate(entries: TimeEntry[], date: string): TimeEntry[] {
	return entries.map((entry) => {
		const startMinute = getMinuteOfDay(entry.startUtc, entry.timeZone);
		const startUtc = wallTimeToUtc(
			date,
			formatClockTime(startMinute),
			entry.timeZone
		);
		const durationMs =
			Date.parse(entry.endUtc) - Date.parse(entry.startUtc);
		return {
			...entry,
			id: window.crypto.randomUUID(),
			startUtc,
			endUtc: new Date(Date.parse(startUtc) + durationMs).toISOString(),
		};
	});
}

function formatDuration(durationMinutes: number): string {
	const hours = Math.floor(durationMinutes / 60);
	const minutes = durationMinutes % 60;
	if (hours === 0) {
		return `${minutes}m`;
	}
	return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

function getTotalDuration(entries: TimeEntry[]): number {
	return entries.reduce(
		(total, entry) =>
			total +
			Math.round(
				(Date.parse(entry.endUtc) - Date.parse(entry.startUtc)) / 60000
			),
		0
	);
}

function formatClockTime(minuteOfDay: number): string {
	const hours = Math.floor(minuteOfDay / MINUTES_PER_HOUR);
	const minutes = minuteOfDay % MINUTES_PER_HOUR;
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(
		2,
		'0'
	)}`;
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
	return new Intl.DateTimeFormat(undefined, {
		...options,
		timeZone: 'UTC',
	}).format(new Date(`${date}T00:00:00.000Z`));
}

function formatTime(timestamp: string, timeZone: string): string {
	return new Intl.DateTimeFormat(undefined, {
		hour: 'numeric',
		minute: '2-digit',
		timeZone,
	}).format(new Date(timestamp));
}
