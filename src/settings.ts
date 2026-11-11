import { DEFAULT_ENTRY_FOLDER, normalizeEntryFolder } from './time-entry-store';

export interface TimeCategory {
	name: string;
	color: string;
	weeklyBudgetHours: number;
	active: boolean;
	sortOrder: number;
}

export interface ControlTimeSettings {
	entryFolder: string;
	categories: TimeCategory[];
}

export const DEFAULT_SETTINGS: ControlTimeSettings = {
	entryFolder: DEFAULT_ENTRY_FOLDER,
	categories: [
		{
			name: 'General',
			color: '#4c9f8b',
			weeklyBudgetHours: 0,
			active: true,
			sortOrder: 0,
		},
	],
};

export function normalizeSettings(value: unknown): ControlTimeSettings {
	const data = isRecord(value) ? value : {};
	let entryFolder = DEFAULT_SETTINGS.entryFolder;
	if (typeof data.entryFolder === 'string') {
		try {
			entryFolder = normalizeEntryFolder(data.entryFolder);
		} catch {
			entryFolder = DEFAULT_SETTINGS.entryFolder;
		}
	}

	const categories = normalizeCategories(data.categories);
	return { entryFolder, categories };
}

export function getDefaultCategory(settings: ControlTimeSettings): string {
	return (
		settings.categories.find((category) => category.active)?.name ??
		DEFAULT_SETTINGS.categories[0]!.name
	);
}

export function isValidCategoryColor(color: string): boolean {
	return /^#[0-9a-fA-F]{6}$/.test(color);
}

function normalizeCategories(value: unknown): TimeCategory[] {
	if (!Array.isArray(value)) {
		return cloneDefaultCategories();
	}

	const categories = value
		.map((item, index) => normalizeCategory(item, index))
		.filter((category): category is TimeCategory => category !== null)
		.sort((left, right) => left.sortOrder - right.sortOrder);
	const uniqueCategories = categories.filter(
		(category, index) =>
			categories.findIndex(
				(candidate) =>
					candidate.name.toLocaleLowerCase() ===
					category.name.toLocaleLowerCase()
			) === index
	);
	if (uniqueCategories.length === 0) {
		return cloneDefaultCategories();
	}
	uniqueCategories.forEach((category, index) => {
		category.sortOrder = index;
	});
	if (!uniqueCategories.some((category) => category.active)) {
		uniqueCategories[0]!.active = true;
	}
	return uniqueCategories;
}

function normalizeCategory(value: unknown, index: number): TimeCategory | null {
	if (
		!isRecord(value) ||
		typeof value.name !== 'string' ||
		typeof value.color !== 'string'
	) {
		return null;
	}
	const name = value.name.trim();
	if (!name || !isValidCategoryColor(value.color)) {
		return null;
	}
	return {
		name,
		color: value.color,
		weeklyBudgetHours:
			typeof value.weeklyBudgetHours === 'number' &&
			Number.isFinite(value.weeklyBudgetHours) &&
			value.weeklyBudgetHours >= 0
				? value.weeklyBudgetHours
				: 0,
		active: typeof value.active === 'boolean' ? value.active : true,
		sortOrder:
			typeof value.sortOrder === 'number' &&
			Number.isFinite(value.sortOrder)
				? value.sortOrder
				: index,
	};
}

function cloneDefaultCategories(): TimeCategory[] {
	return DEFAULT_SETTINGS.categories.map((category) => ({ ...category }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
