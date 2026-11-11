import { parseYaml, stringifyYaml } from 'obsidian';

const TIME_ENTRY_SCHEMA_VERSION = 1;

export interface TimeEntry {
	id: string;
	name: string;
	category: string;
	startUtc: string;
	endUtc: string;
	timeZone: string;
}

export interface TimeEntrySuggestion {
	name: string;
	category: string;
	durationMinutes: number;
}

interface TimeEntryDocument {
	controlTime: {
		version: number;
		date: string;
		entries: TimeEntry[];
	};
}

export interface ParsedTimeEntryDocument {
	date: string;
	entries: TimeEntry[];
}

export function parseTimeEntryFile(content: string, date: string): TimeEntry[] {
	validateTimeEntryDate(date);
	const document = parseTimeEntryDocument(content);
	if (document.date !== date) {
		throw new Error(`The document date must match ${date}.`);
	}
	return document.entries;
}

export function parseTimeEntryDocument(
	content: string
): ParsedTimeEntryDocument {
	const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
	if (!match) {
		throw new Error('Missing CONTROL Time YAML frontmatter.');
	}

	let document: unknown;
	try {
		document = parseYaml(match[1] ?? '');
	} catch {
		throw new Error('Invalid YAML in CONTROL Time frontmatter.');
	}

	if (!isRecord(document) || !isRecord(document.controlTime)) {
		throw new Error('Missing CONTROL Time document data.');
	}

	const metadata = document.controlTime;
	if (metadata.version !== TIME_ENTRY_SCHEMA_VERSION) {
		throw new Error(
			`Unsupported time-entry schema version: ${String(
				metadata.version
			)}.`
		);
	}
	const documentDate =
		metadata.date instanceof Date
			? metadata.date.toISOString().slice(0, 10)
			: metadata.date;
	if (typeof documentDate !== 'string') {
		throw new Error('The CONTROL Time document date must be a date.');
	}
	validateTimeEntryDate(documentDate);
	if (!Array.isArray(metadata.entries)) {
		throw new Error('The CONTROL Time entries field must be a list.');
	}

	const entries = metadata.entries.map((entry) =>
		validateTimeEntry(entry, documentDate)
	);
	assertUniqueIds(entries);
	return { date: documentDate, entries };
}

export function stringifyTimeEntryFile(
	date: string,
	entries: TimeEntry[]
): string {
	validateTimeEntryDate(date);
	const validatedEntries = entries.map((entry) =>
		validateTimeEntry(entry, date)
	);
	assertUniqueIds(validatedEntries);

	const document: TimeEntryDocument = {
		controlTime: {
			version: TIME_ENTRY_SCHEMA_VERSION,
			date,
			entries: validatedEntries,
		},
	};
	const frontmatter = stringifyYaml(document);
	return `---\n${frontmatter}---\n\n${renderReadableSummary(
		date,
		validatedEntries
	)}`;
}

function validateTimeEntry(value: unknown, date: string): TimeEntry {
	if (!isRecord(value)) {
		throw new Error('Each time entry must be an object.');
	}

	const id = requiredString(value.id, 'id');
	const name = requiredString(value.name, 'name');
	const category = requiredString(value.category, 'category');
	const startUtc = requiredUtcTimestamp(value.startUtc, 'startUtc');
	const endUtc = requiredUtcTimestamp(value.endUtc, 'endUtc');
	const timeZone = requiredString(value.timeZone, 'timeZone');
	const start = parseUtcTimestamp(startUtc, 'startUtc');
	const end = parseUtcTimestamp(endUtc, 'endUtc');

	if (end <= start) {
		throw new Error(`Entry ${id} must end after it starts.`);
	}
	validateTimeZone(timeZone);
	const endDate = dateInTimeZone(end, timeZone);
	if (
		dateInTimeZone(start, timeZone) !== date ||
		(endDate !== date &&
			!(endDate === addDays(date, 1) && isLocalMidnight(end, timeZone)))
	) {
		throw new Error(
			`Entry ${id} must start and end on ${date} in ${timeZone}.`
		);
	}

	const entry: TimeEntry = { id, name, category, startUtc, endUtc, timeZone };
	return entry;
}

function renderReadableSummary(date: string, entries: TimeEntry[]): string {
	if (entries.length === 0) {
		return `# Time entries for ${date}\n\nNo entries.`;
	}

	const lines = [`# Time entries for ${date}`];
	for (const entry of entries) {
		const start = formatLocalTime(entry.startUtc, entry.timeZone);
		const end = formatLocalTime(entry.endUtc, entry.timeZone);
		lines.push(
			'',
			`## ${entry.name}`,
			'',
			`- Category: ${entry.category}`,
			`- Time: ${start} to ${end}`
		);
	}
	return lines.join('\n');
}

function formatLocalTime(timestamp: string, timeZone: string): string {
	return new Intl.DateTimeFormat('en-US', {
		day: '2-digit',
		month: 'short',
		year: 'numeric',
		hour: 'numeric',
		minute: '2-digit',
		timeZone,
		timeZoneName: 'short',
	}).format(new Date(timestamp));
}

function parseUtcTimestamp(value: string, field: string): number {
	const timestamp = Date.parse(value);
	if (
		!Number.isFinite(timestamp) ||
		new Date(timestamp).toISOString() !== value
	) {
		throw new Error(`${field} must be a valid UTC ISO timestamp.`);
	}
	return timestamp;
}

function validateTimeZone(timeZone: string): void {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone });
	} catch {
		throw new Error(`Invalid IANA time zone: ${timeZone}.`);
	}
}

function dateInTimeZone(timestamp: number, timeZone: string): string {
	const parts = new Intl.DateTimeFormat('en-US', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		timeZone,
	}).formatToParts(timestamp);
	const values = Object.fromEntries(
		parts.map(({ type, value }) => [type, value])
	);
	return `${values.year}-${values.month}-${values.day}`;
}

function isLocalMidnight(timestamp: number, timeZone: string): boolean {
	const parts = new Intl.DateTimeFormat('en-GB', {
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23',
		timeZone,
	}).formatToParts(timestamp);
	const values = Object.fromEntries(
		parts.map(({ type, value }) => [type, value])
	);
	return (
		values.hour === '00' &&
		values.minute === '00' &&
		values.second === '00' &&
		timestamp % 1000 === 0
	);
}

function addDays(date: string, days: number): string {
	const timestamp = Date.parse(`${date}T00:00:00.000Z`);
	return new Date(timestamp + days * 24 * 60 * 60 * 1000)
		.toISOString()
		.slice(0, 10);
}

export function validateTimeEntryDate(date: string): void {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
		throw new Error(`Invalid day date: ${date}. Expected YYYY-MM-DD.`);
	}
	const timestamp = Date.parse(`${date}T00:00:00.000Z`);
	if (
		!Number.isFinite(timestamp) ||
		new Date(timestamp).toISOString().slice(0, 10) !== date
	) {
		throw new Error(`Invalid day date: ${date}. Expected YYYY-MM-DD.`);
	}
}

function requiredString(value: unknown, field: string): string {
	if (typeof value !== 'string' || value.trim().length === 0) {
		throw new Error(`Time entry ${field} must be a non-empty string.`);
	}
	return value;
}

function requiredUtcTimestamp(value: unknown, field: string): string {
	if (value instanceof Date && Number.isFinite(value.getTime())) {
		return value.toISOString();
	}
	return requiredString(value, field);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertUniqueIds(entries: TimeEntry[]): void {
	const ids = new Set<string>();
	for (const entry of entries) {
		if (ids.has(entry.id)) {
			throw new Error(`Duplicate time-entry id: ${entry.id}.`);
		}
		ids.add(entry.id);
	}
}
