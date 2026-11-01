import { TimeEntry } from './time-entry';
import { wallTimeToUtc } from './time-entry-modal';

interface ClockifyColumns {
	startDate: number;
	startTime: number;
	endDate: number;
	endTime: number;
	description: number;
	project: number;
	task: number;
}

export type ClockifyDateFormat = 'auto' | 'mdy' | 'dmy';

export function parseClockifyCsv(
	content: string,
	timeZone: string,
	fallbackCategory: string,
	categories: string[],
	dateFormat: ClockifyDateFormat = 'auto'
): TimeEntry[] {
	validateTimeZone(timeZone);
	if (!fallbackCategory.trim()) {
		throw new Error('Select a category for imported entries.');
	}
	const rows = parseCsv(content);
	if (rows.length < 2) {
		throw new Error('The CSV does not contain any time entries.');
	}
	const columns = resolveColumns(rows[0] ?? []);
	const categoryLookup = new Map(
		categories.map((category) => [category.toLocaleLowerCase(), category])
	);
	const entries: TimeEntry[] = [];

	for (let index = 1; index < rows.length; index += 1) {
		const row = rows[index] ?? [];
		if (row.every((value) => !value.trim())) {
			continue;
		}
	try {
			const startUtc = parseClockifyDateTime(
				row[columns.startDate] ?? '',
				row[columns.startTime] ?? '',
				timeZone,
				dateFormat
			);
			const endUtc = parseClockifyDateTime(
				row[columns.endDate] ?? '',
				row[columns.endTime] ?? '',
				timeZone,
				dateFormat
			);
			const start = Date.parse(startUtc);
			const end = Date.parse(endUtc);
			if (end <= start) {
				throw new Error('End time must be after start time.');
			}
			const description = cell(row, columns.description);
			const project = cell(row, columns.project);
			const task = cell(row, columns.task);
			const name = description || task || project;
			if (!name) {
				throw new Error('The row has no description, task, or project.');
			}
			let category = fallbackCategory;
			if (project) {
				const projectKey = project.toLocaleLowerCase();
				category = categoryLookup.get(projectKey) ?? project;
				categoryLookup.set(projectKey, category);
			}
			entries.push(
				...splitEntryAcrossDays(
					name,
					category,
					start,
					end,
					timeZone
				)
			);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new Error(`Clockify CSV row ${index + 1}: ${message}`);
		}
	}
	if (entries.length === 0) {
		throw new Error('The CSV does not contain any time entries.');
	}
	return entries;
}

export function countClockifyCsvRows(content: string): number {
	return Math.max(0, parseCsv(content).length - 1);
}

function resolveColumns(headers: string[]): ClockifyColumns {
	const normalized = headers.map(normalizeHeader);
	const find = (...names: string[]): number =>
		normalized.findIndex((header) => names.includes(header));
	const startDate = find('startdate');
	const startTime = find('starttime');
	const endDate = find('enddate');
	const endTime = find('endtime');
	if ([startDate, startTime, endDate, endTime].some((index) => index < 0)) {
		throw new Error(
			'Expected Clockify CSV columns: Start Date, Start Time, End Date, and End Time.'
		);
	}
	return {
		startDate,
		startTime,
		endDate,
		endTime,
		description: find('description', 'entrydescription'),
		project: find('project', 'projectname'),
		task: find('task', 'taskname'),
	};
}

function parseClockifyDateTime(
	dateValue: string,
	timeValue: string,
	timeZone: string,
	dateFormat: ClockifyDateFormat
): string {
	const date = parseDate(dateValue, dateFormat);
	const time = parseTime(timeValue);
	const minuteTime = `${String(time.hour).padStart(2, '0')}:${String(
		time.minute
	).padStart(2, '0')}`;
	const minuteTimestamp = Date.parse(wallTimeToUtc(date, minuteTime, timeZone));
	return new Date(
		minuteTimestamp + time.second * 1000 + time.millisecond
	).toISOString();
}

function parseDate(value: string, dateFormat: ClockifyDateFormat): string {
	const trimmed = value.trim();
	let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
	if (match) {
		return validateDateParts(Number(match[1]), Number(match[2]), Number(match[3]));
	}
	match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
	if (match) {
		const first = Number(match[1]);
		const second = Number(match[2]);
		let order = dateFormat;
		if (order === 'auto') {
			if (first > 12 && second <= 12) {
				order = 'dmy';
			} else if (second > 12 && first <= 12) {
				order = 'mdy';
			} else {
				throw new Error(
					`Ambiguous date: ${trimmed}. Select month/day/year or day/month/year.`
				);
			}
		}
		const month = order === 'mdy' ? first : second;
		const day = order === 'mdy' ? second : first;
		return validateDateParts(Number(match[3]), month, day);
	}
	throw new Error(`Unsupported date format: ${trimmed}. Use YYYY-MM-DD or MM/DD/YYYY.`);
}

function validateDateParts(year: number, month: number, day: number): string {
	const date = `${String(year).padStart(4, '0')}-${String(month).padStart(
		2,
		'0'
	)}-${String(day).padStart(2, '0')}`;
	const timestamp = Date.parse(`${date}T00:00:00.000Z`);
	if (
		!Number.isFinite(timestamp) ||
		new Date(timestamp).toISOString().slice(0, 10) !== date
	) {
		throw new Error(`Invalid date: ${date}.`);
	}
	return date;
}

function parseTime(value: string): {
	hour: number;
	minute: number;
	second: number;
	millisecond: number;
} {
	const trimmed = value.trim();
	const match = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(AM|PM)?$/i.exec(
		trimmed
	);
	if (!match) {
		throw new Error(`Unsupported time format: ${trimmed}.`);
	}
	let hour = Number(match[1]);
	const minute = Number(match[2]);
	const second = Number(match[3] ?? 0);
	const millisecond = Number((match[4] ?? '').padEnd(3, '0') || 0);
	const meridiem = match[5]?.toUpperCase();
	if (meridiem) {
		if (hour < 1 || hour > 12) {
			throw new Error(`Invalid time: ${trimmed}.`);
		}
		hour = (hour % 12) + (meridiem === 'PM' ? 12 : 0);
	}
	if (hour > 23 || minute > 59 || second > 59) {
		throw new Error(`Invalid time: ${trimmed}.`);
	}
	return { hour, minute, second, millisecond };
}

function splitEntryAcrossDays(
	name: string,
	category: string,
	start: number,
	end: number,
	timeZone: string
): TimeEntry[] {
	const entries: TimeEntry[] = [];
	let segmentStart = start;
	while (segmentStart < end) {
		const date = dateInTimeZone(segmentStart, timeZone);
		const nextDate = addDays(date, 1);
		const midnight = Date.parse(wallTimeToUtc(nextDate, '00:00', timeZone));
		if (midnight <= segmentStart) {
			throw new Error(`Unable to split entry at midnight in ${timeZone}.`);
		}
		const segmentEnd = Math.min(end, midnight);
		entries.push({
			id: window.crypto.randomUUID(),
			name,
			category,
			startUtc: new Date(segmentStart).toISOString(),
			endUtc: new Date(segmentEnd).toISOString(),
			timeZone,
		});
		segmentStart = segmentEnd;
	}
	return entries;
}

function dateInTimeZone(timestamp: number, timeZone: string): string {
	const parts = new Intl.DateTimeFormat('en-CA', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		timeZone,
	}).formatToParts(timestamp);
	const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
	return `${values.year}-${values.month}-${values.day}`;
}

function addDays(date: string, days: number): string {
	const timestamp = Date.parse(`${date}T00:00:00.000Z`);
	return new Date(timestamp + days * 24 * 60 * 60 * 1000)
		.toISOString()
		.slice(0, 10);
}

function parseCsv(content: string): string[][] {
	const rows: string[][] = [];
	let row: string[] = [];
	let field = '';
	let quoted = false;
	for (let index = 0; index < content.length; index += 1) {
		const character = content[index]!;
		if (quoted) {
			if (character === '"' && content[index + 1] === '"') {
				field += '"';
				index += 1;
			} else if (character === '"') {
				quoted = false;
			} else {
				field += character;
			}
		} else if (character === '"' && field.length === 0) {
			quoted = true;
		} else if (character === ',') {
			row.push(field);
			field = '';
		} else if (character === '\n' || character === '\r') {
			if (character === '\r' && content[index + 1] === '\n') {
				index += 1;
			}
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else {
			field += character;
		}
	}
	if (quoted) {
		throw new Error('The CSV contains an unclosed quoted field.');
	}
	if (field.length > 0 || row.length > 0) {
		row.push(field);
		rows.push(row);
	}
	return rows;
}

function normalizeHeader(value: string): string {
	return value.replace(/^\uFEFF/, '').toLocaleLowerCase().replace(/[^a-z]/g, '');
}

function cell(row: string[], index: number): string {
	return index < 0 ? '' : (row[index] ?? '').trim();
}

function validateTimeZone(timeZone: string): void {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone });
	} catch {
		throw new Error(`Invalid IANA time zone: ${timeZone}.`);
	}
}