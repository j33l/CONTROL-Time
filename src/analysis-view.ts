import { ItemView, setIcon, WorkspaceLeaf } from 'obsidian';
import type ControlTimePlugin from './main';
import { TimeEntry } from './time-entry';

export const ANALYSIS_VIEW_TYPE = 'control-time-analysis';
const DAY_MS = 24 * 60 * 60 * 1000;

interface AnalysisDay {
	date: string;
	entries: TimeEntry[];
}

interface CategoryTotal {
	name: string;
	color: string;
	milliseconds: number;
	weeklyBudgetHours: number;
}

export class AnalysisView extends ItemView {
	private startDate = getWeekStart(getLocalDate());
	private endDate = addDays(this.startDate, 6);
	private preset: 'current' | 'previous' | 'custom' = 'current';
	private toolbarEl?: HTMLElement;
	private headingEl?: HTMLElement;
	private contentElView?: HTMLElement;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: ControlTimePlugin
	) {
		super(leaf);
	}

	getViewType(): string {
		return ANALYSIS_VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'CONTROL Time Analysis';
	}

	getIcon(): string {
		return 'chart-no-axes-combined';
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass('control-time-analysis-view');
		const header = this.contentEl.createDiv({
			cls: 'control-time-analysis-header',
		});
		this.toolbarEl = header.createDiv({
			cls: 'control-time-analysis-toolbar',
		});
		this.headingEl = header.createEl('h2', {
			cls: 'control-time-analysis-heading',
		});
		this.contentElView = this.contentEl.createDiv({
			cls: 'control-time-analysis-content',
		});
		await this.refresh();
	}

	async onClose(): Promise<void> {
		this.contentEl.empty();
	}

	private async refresh(): Promise<void> {
		if (!this.toolbarEl || !this.headingEl || !this.contentElView) {
			return;
		}
		this.renderToolbar();
		this.headingEl.setText(formatRange(this.startDate, this.endDate));
		this.contentElView.empty();
		try {
			const days = await this.readRange();
			this.renderReport(this.contentElView, days);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			this.contentElView.createDiv({
				cls: 'control-time-analysis-error',
				text: `Could not load analysis: ${message}`,
			});
		}
	}

	private renderToolbar(): void {
		if (!this.toolbarEl) {
			return;
		}
		this.toolbarEl.empty();
		const navigation = this.toolbarEl.createDiv({
			cls: 'control-time-analysis-navigation',
		});
		this.addIconButton(navigation, 'chevron-left', 'Previous period', () =>
			this.shiftRange(-1)
		);
		const todayButton = navigation.createEl('button', {
			text: 'Today',
			attr: { type: 'button' },
		});
		todayButton.addEventListener('click', () => {
			this.preset = 'current';
			this.startDate = getWeekStart(getLocalDate());
			this.endDate = addDays(this.startDate, 6);
			void this.refresh();
		});
		this.addIconButton(navigation, 'chevron-right', 'Next period', () =>
			this.shiftRange(1)
		);

		const dateControls = this.toolbarEl.createDiv({
			cls: 'control-time-analysis-dates',
		});
		const preset = dateControls.createEl('select', {
			attr: { 'aria-label': 'Analysis period' },
		});
		for (const [value, label] of [
			['current', 'This week'],
			['previous', 'Last week'],
			['custom', 'Custom range'],
		] as const) {
			const option = preset.createEl('option', {
				text: label,
				attr: { value },
			});
			option.selected = this.preset === value;
		}
		preset.addEventListener('change', () => {
			if (preset.value === 'current') {
				this.preset = 'current';
				this.startDate = getWeekStart(getLocalDate());
				this.endDate = addDays(this.startDate, 6);
			} else if (preset.value === 'previous') {
				this.preset = 'previous';
				this.startDate = addDays(getWeekStart(getLocalDate()), -7);
				this.endDate = addDays(this.startDate, 6);
			} else {
				this.preset = 'custom';
			}
			void this.refresh();
		});
		this.addDateInput(
			dateControls,
			'Start date',
			this.startDate,
			(date) => {
				this.startDate = date;
				this.preset = 'custom';
				if (this.endDate < date) {
					this.endDate = date;
				}
				void this.refresh();
			}
		);
		this.addDateInput(dateControls, 'End date', this.endDate, (date) => {
			this.endDate = date;
			this.preset = 'custom';
			if (this.startDate > date) {
				this.startDate = date;
			}
			void this.refresh();
		});
	}

	private addIconButton(
		container: HTMLElement,
		icon: string,
		label: string,
		onClick: () => void
	): void {
		const button = container.createEl('button', {
			cls: 'control-time-analysis-icon-button',
			attr: { type: 'button', 'aria-label': label, title: label },
		});
		setIcon(button, icon);
		button.addEventListener('click', onClick);
	}

	private addDateInput(
		container: HTMLElement,
		label: string,
		value: string,
		onChange: (date: string) => void
	): void {
		const input = container.createEl('input', {
			attr: { type: 'date', 'aria-label': label, value },
		});
		input.addEventListener('change', () => {
			if (isValidDate(input.value)) {
				onChange(input.value);
			}
		});
	}

	private shiftRange(direction: number): void {
		const length = dateDifference(this.startDate, this.endDate) + 1;
		const shift =
			this.preset === 'current' || this.preset === 'previous'
				? 7
				: length;
		this.startDate = addDays(this.startDate, direction * shift);
		this.endDate = addDays(this.endDate, direction * shift);
		if (this.preset !== 'custom') {
			this.preset = direction < 0 ? 'previous' : 'current';
		}
		void this.refresh();
	}

	private async readRange(): Promise<AnalysisDay[]> {
		const dates: string[] = [];
		for (
			let date = this.startDate;
			date <= this.endDate;
			date = addDays(date, 1)
		) {
			dates.push(date);
		}
		return Promise.all(
			dates.map(async (date) => ({
				date,
				entries: await this.plugin.timeEntries.readDay(date),
			}))
		);
	}

	private renderReport(container: HTMLElement, days: AnalysisDay[]): void {
		const categoryTotals = new Map<string, CategoryTotal>();
		const entryTotals = new Map<string, number>();
		let totalMilliseconds = 0;
		let totalEntries = 0;
		for (const category of this.plugin.settings.categories) {
			if (category.weeklyBudgetHours > 0) {
				categoryTotals.set(category.name, {
					name: category.name,
					color: category.color,
					milliseconds: 0,
					weeklyBudgetHours: category.weeklyBudgetHours,
				});
			}
		}
		for (const day of days) {
			for (const entry of day.entries) {
				const milliseconds =
					Date.parse(entry.endUtc) - Date.parse(entry.startUtc);
				const category = this.plugin.settings.categories.find(
					(item) => item.name === entry.category
				);
				const current = categoryTotals.get(entry.category) ?? {
					name: entry.category,
					color: category?.color ?? '#87949e',
					milliseconds: 0,
					weeklyBudgetHours: category?.weeklyBudgetHours ?? 0,
				};
				current.milliseconds += milliseconds;
				categoryTotals.set(entry.category, current);
				entryTotals.set(
					entry.name,
					(entryTotals.get(entry.name) ?? 0) + milliseconds
				);
				totalMilliseconds += milliseconds;
				totalEntries += 1;
			}
		}
		const categories = [...categoryTotals.values()].sort(
			(left, right) => right.milliseconds - left.milliseconds
		);
		const topCategory = categories[0]?.name ?? '—';
		const busiestDay = days.reduce<AnalysisDay | undefined>((best, day) => {
			const duration = getDayDuration(day.entries);
			return !best || duration > getDayDuration(best.entries)
				? day
				: best;
		}, undefined);

		const summary = container.createDiv({
			cls: 'control-time-analysis-summary',
		});
		this.renderMetric(
			summary,
			'Total time',
			formatDuration(totalMilliseconds)
		);
		this.renderMetric(summary, 'Top category', topCategory);
		this.renderMetric(summary, 'Entries', String(totalEntries));
		this.renderMetric(
			summary,
			'Busiest day',
			busiestDay && getDayDuration(busiestDay.entries) > 0
				? `${formatDate(busiestDay.date, {
						weekday: 'short',
				  })} · ${formatDuration(getDayDuration(busiestDay.entries))}`
				: '—'
		);

		const dailySection = container.createDiv({
			cls: 'control-time-analysis-section',
		});
		dailySection.createEl('h3', { text: 'Time by day' });
		this.renderDailyChart(dailySection, days, categories);

		const categorySection = container.createDiv({
			cls: 'control-time-analysis-section control-time-analysis-categories',
		});
		categorySection.createEl('h3', { text: 'Time by category' });
		this.renderCategoryChart(
			categorySection,
			categories,
			totalMilliseconds,
			dateDifference(this.startDate, this.endDate) + 1
		);
	}

	private renderMetric(
		container: HTMLElement,
		label: string,
		value: string
	): void {
		const metric = container.createDiv({
			cls: 'control-time-analysis-metric',
		});
		metric.createDiv({
			cls: 'control-time-analysis-metric-label',
			text: label,
		});
		metric.createDiv({
			cls: 'control-time-analysis-metric-value',
			text: value,
		});
	}

	private renderDailyChart(
		container: HTMLElement,
		days: AnalysisDay[],
		categories: CategoryTotal[]
	): void {
		const maxDuration = Math.max(
			...days.map((day) => getDayDuration(day.entries)),
			1
		);
		const scroll = container.createDiv({
			cls: 'control-time-analysis-chart-scroll',
		});
		const chart = scroll.createDiv({
			cls: 'control-time-analysis-daily-chart',
		});
		for (const day of days) {
			const dayDuration = getDayDuration(day.entries);
			const column = chart.createDiv({
				cls: 'control-time-analysis-day',
			});
			column.setAttribute(
				'aria-label',
				`${formatDate(day.date, {
					weekday: 'long',
					month: 'short',
					day: 'numeric',
				})}: ${formatDuration(dayDuration)}`
			);
			column.createDiv({
				cls: 'control-time-analysis-day-total',
				text: formatDuration(dayDuration),
			});
			const stack = column.createDiv({
				cls: 'control-time-analysis-stack',
			});
			for (const category of categories) {
				const duration = day.entries.reduce(
					(total, entry) =>
						entry.category === category.name
							? total +
							  Date.parse(entry.endUtc) -
							  Date.parse(entry.startUtc)
							: total,
					0
				);
				if (duration === 0) {
					continue;
				}
				const segment = stack.createDiv({
					cls: 'control-time-analysis-segment',
				});
				segment.style.height = `${(duration / maxDuration) * 100}%`;
				segment.style.backgroundColor = category.color;
				segment.setAttribute(
					'aria-label',
					`${category.name}: ${formatDuration(duration)}`
				);
			}
			column.createDiv({
				cls: 'control-time-analysis-day-label',
				text: formatDate(day.date, {
					weekday: 'short',
					month: 'short',
					day: 'numeric',
				}),
			});
		}
	}

	private renderCategoryChart(
		container: HTMLElement,
		categories: CategoryTotal[],
		totalMilliseconds: number,
		periodDays: number
	): void {
		const body = container.createDiv({
			cls: 'control-time-analysis-category-body',
		});
		const donut = body.createDiv({ cls: 'control-time-analysis-donut' });
		const slices: string[] = [];
		let offset = 0;
		for (const category of categories) {
			const share =
				totalMilliseconds > 0
					? (category.milliseconds / totalMilliseconds) * 100
					: 0;
			if (share > 0) {
				slices.push(`${category.color} ${offset}% ${offset + share}%`);
				offset += share;
			}
		}
		donut.style.background =
			slices.length > 0
				? `conic-gradient(${slices.join(', ')})`
				: 'var(--background-modifier-border)';
		donut.setAttribute('role', 'img');
		donut.setAttribute(
			'aria-label',
			`Time by category, ${formatDuration(totalMilliseconds)} total`
		);
		donut.createDiv({ cls: 'control-time-analysis-donut-hole' }).createDiv({
			cls: 'control-time-analysis-donut-total',
			text: formatDuration(totalMilliseconds),
		});
		const legend = body.createDiv({ cls: 'control-time-analysis-legend' });
		if (categories.length === 0) {
			legend.createDiv({
				cls: 'control-time-analysis-empty',
				text: 'No entries in this period.',
			});
			return;
		}
		const categoryHeader = legend.createDiv({
			cls: 'control-time-analysis-category-header',
		});
		categoryHeader.createSpan({
			cls: 'control-time-analysis-category-header-spent',
			text: 'Spent',
		});
		categoryHeader.createSpan({
			cls: 'control-time-analysis-category-header-budget',
			text: 'Budget',
		});
		const budgets = new Map(
			categories.map((category) => [
				category.name,
				(category.weeklyBudgetHours * 60 * 60 * 1000 * periodDays) / 7,
			])
		);
		const scaleMaximum = Math.max(
			1,
			...categories.flatMap((category) => [
				category.milliseconds,
				budgets.get(category.name) ?? 0,
			])
		);
		for (const category of categories) {
			const share =
				totalMilliseconds > 0
					? (category.milliseconds / totalMilliseconds) * 100
					: 0;
			const row = legend.createDiv({
				cls: 'control-time-analysis-category-row',
			});
			const name = row.createDiv({
				cls: 'control-time-analysis-category-name',
			});
			name.createSpan({
				cls: 'control-time-analysis-swatch',
			}).style.backgroundColor = category.color;
			name.createSpan({ text: category.name });
			row.createDiv({
				cls: 'control-time-analysis-category-duration',
				text: formatDuration(category.milliseconds),
			});
			const budget = budgets.get(category.name) ?? 0;
			row.createDiv({
				cls: 'control-time-analysis-category-budget',
				text:
					category.weeklyBudgetHours > 0
						? formatDuration(budget)
						: 'No budget',
				attr: {
					title:
						category.weeklyBudgetHours > 0
							? `Budget for selected range: ${formatDuration(budget)}`
							: 'No weekly budget set',
				},
			});
			const bar = row.createDiv({
				cls: 'control-time-analysis-category-bar',
			});
			bar.setAttribute(
				'aria-label',
				`${category.name}: ${formatDuration(category.milliseconds)} logged, ${category.weeklyBudgetHours > 0 ? `${formatDuration(budget)} budget for selected range` : 'no budget set'}`
			);
			bar.setAttribute('role', 'img');
			const fill = bar.createDiv({
				cls: 'control-time-analysis-category-fill',
			});
			fill.style.width = `${(category.milliseconds / scaleMaximum) * 100}%`;
			fill.style.backgroundColor = category.color;
			if (budget > 0) {
				const marker = bar.createDiv({
					cls: 'control-time-analysis-category-budget-marker',
				});
				marker.style.left = `${(budget / scaleMaximum) * 100}%`;
			}
			row.createDiv({
				cls: 'control-time-analysis-category-share',
				text: `${share.toFixed(1)}%`,
			});
		}
	}
}

function getDayDuration(entries: TimeEntry[]): number {
	return entries.reduce(
		(total, entry) =>
			total + Date.parse(entry.endUtc) - Date.parse(entry.startUtc),
		0
	);
}

function formatDuration(milliseconds: number): string {
	const seconds = Math.floor(milliseconds / 1000);
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const remainingSeconds = seconds % 60;
	return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(
		2,
		'0'
	)}:${String(remainingSeconds).padStart(2, '0')}`;
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions): string {
	return new Intl.DateTimeFormat(undefined, options).format(
		new Date(`${date}T12:00:00`)
	);
}

function formatRange(start: string, end: string): string {
	const startDate = new Date(`${start}T12:00:00`);
	const endDate = new Date(`${end}T12:00:00`);
	const sameYear = start.slice(0, 4) === end.slice(0, 4);
	const startLabel = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		...(sameYear ? {} : { year: 'numeric' }),
	}).format(startDate);
	const endLabel = new Intl.DateTimeFormat(undefined, {
		month: 'short',
		day: 'numeric',
		year: 'numeric',
	}).format(endDate);
	return `${startLabel} – ${endLabel}`;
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

function getWeekStart(date: string): string {
	const weekday = new Date(`${date}T12:00:00`).getDay();
	return addDays(date, -((weekday + 6) % 7));
}

function addDays(date: string, amount: number): string {
	const result = new Date(`${date}T12:00:00`);
	result.setDate(result.getDate() + amount);
	return `${result.getFullYear()}-${String(result.getMonth() + 1).padStart(
		2,
		'0'
	)}-${String(result.getDate()).padStart(2, '0')}`;
}

function dateDifference(start: string, end: string): number {
	return (
		(Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
		DAY_MS
	);
}

function isValidDate(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
		return false;
	}
	const parsed = new Date(`${value}T00:00:00Z`);
	return (
		Number.isFinite(parsed.getTime()) &&
		parsed.toISOString().slice(0, 10) === value
	);
}
