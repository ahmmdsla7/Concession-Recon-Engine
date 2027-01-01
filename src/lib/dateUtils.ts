import { APP_TIMEZONE } from '../constants';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const LONG_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const EXCEL_EPOCH_UTC_MS = Date.UTC(1899, 11, 30, 0, 0, 0, 0);
const SECONDS_PER_DAY = 86400;

interface DateTimeParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const cairoFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: APP_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function pad2(n: number): string {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

function isValidYMD(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function dateToCairoParts(date: Date): DateTimeParts | null {
  if (Number.isNaN(date.getTime())) return null;
  const parts = cairoFormatter.formatToParts(date);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'second') second = Number(p.value);
  }
  return { year, month, day, hour, minute, second };
}

/**
 * Converts an Excel serial date/datetime (UTC epoch 1899-12-30) to exact wall-clock parts.
 * Rounds to the nearest second to avoid floating-point jitter (e.g. 23:59:59.9999 -> 00:00:00).
 */
export function excelSerialToParts(serial: number): DateTimeParts | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  const totalSeconds = Math.round(serial * SECONDS_PER_DAY);
  const utc = new Date(EXCEL_EPOCH_UTC_MS + totalSeconds * 1000);
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
    hour: utc.getUTCHours(),
    minute: utc.getUTCMinutes(),
    second: utc.getUTCSeconds(),
  };
}

export function partsToIsoDate(p: Pick<DateTimeParts, 'year' | 'month' | 'day'>): string {
  return `${String(p.year).padStart(4, '0')}-${pad2(p.month)}-${pad2(p.day)}`;
}

export function partsToLiteralTimestamp(p: DateTimeParts): string {
  return `${partsToIsoDate(p)} ${pad2(p.hour)}:${pad2(p.minute)}:${pad2(p.second)}`;
}

/** Formats "YYYY-MM-DD" into "dd-MMM-yy" (e.g. "27-Dec-26"), matching Ready CSV exports. */
export function formatDisplayDate(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  const yy = m[1].slice(-2);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  const monthLabel = SHORT_MONTHS[monthIdx];
  if (!monthLabel) return isoDate;
  return `${pad2(day)}-${monthLabel}-${yy}`;
}

function expandTwoDigitYear(y: number): number {
  return y < 100 ? (y >= 70 ? 1900 + y : 2000 + y) : y;
}

function to24Hour(hour: number, meridiem?: string): number {
  if (!meridiem) return hour;
  const up = meridiem.toUpperCase();
  if (up === 'AM') return hour === 12 ? 0 : hour;
  if (up === 'PM') return hour === 12 ? 12 : hour + 12;
  return hour;
}

export type DateOrder = 'MDY' | 'DMY';

/**
 * Inspects sample date values in a column to auto-detect DD/MM/YYYY vs MM/DD/YYYY.
 * Returns 'DMY' if any first component exceeds 12, 'MDY' if any second exceeds 12,
 * and falls back to 'MDY' when all slash dates are ambiguous (<= 12).
 */
export function detectDateOrder(values: unknown[]): DateOrder {
  let dmyVotes = 0;
  let mdyVotes = 0;
  const limit = Math.min(values.length, 500);
  for (let i = 0; i < limit; i++) {
    const v = values[i];
    if (typeof v !== 'string') continue;
    const raw = v.trim();
    if (!raw) continue;
    const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:[,\s].*)?$/.exec(raw);
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a > 12 && b >= 1 && b <= 12) dmyVotes++;
    else if (b > 12 && a >= 1 && a <= 12) mdyVotes++;
  }
  if (dmyVotes > mdyVotes) return 'DMY';
  return 'MDY';
}

/**
 * Parses a Concession date cell into ISO "YYYY-MM-DD" using Africa/Cairo timezone
 * for Date objects and tz-aware ISO strings, and UTC epoch for Excel serial numbers.
 * Supports: Excel serials, Date objects, YYYY-MM-DD, MM/DD/YYYY or DD/MM/YYYY, "MMM dd, yyyy".
 */
export function parseConcessionIsoDate(value: unknown, dateOrder: DateOrder = 'MDY'): string | null {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'number') {
    const parts = excelSerialToParts(value);
    return parts ? partsToIsoDate(parts) : null;
  }

  if (value instanceof Date) {
    const parts = dateToCairoParts(value);
    return parts ? partsToIsoDate(parts) : null;
  }

  const raw = String(value).trim();
  if (!raw) return null;

  // Numeric string representing Excel serial
  if (/^\d{4,6}(\.\d+)?$/.test(raw)) {
    const num = Number(raw);
    const parts = excelSerialToParts(num);
    if (parts) return partsToIsoDate(parts);
  }

  // ISO with explicit timezone (Z or +/-HH:MM) -> convert to Africa/Cairo
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    const d = new Date(raw.replace(' ', 'T'));
    const parts = dateToCairoParts(d);
    if (parts) return partsToIsoDate(parts);
  }

  // YYYY-MM-DD (optionally followed by time)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(raw);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const mo = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (isValidYMD(y, mo, d)) return partsToIsoDate({ year: y, month: mo, day: d });
  }

  // MM/DD/YYYY or DD/MM/YYYY (or 2-digit year, optionally followed by time)
  const slashMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:[,\s]+.*)?$/.exec(raw);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const y = expandTwoDigitYear(Number(slashMatch[3]));
    const mo = dateOrder === 'DMY' ? p2 : p1;
    const d = dateOrder === 'DMY' ? p1 : p2;
    if (isValidYMD(y, mo, d)) return partsToIsoDate({ year: y, month: mo, day: d });
    // Safe fallback if one component is unambiguously > 12
    if (dateOrder === 'MDY' && p1 > 12 && isValidYMD(y, p2, p1)) {
      return partsToIsoDate({ year: y, month: p2, day: p1 });
    }
    if (dateOrder === 'DMY' && p2 > 12 && isValidYMD(y, p1, p2)) {
      return partsToIsoDate({ year: y, month: p1, day: p2 });
    }
  }

  // "MMM dd, yyyy" or "dd MMM yyyy"
  const mdyText = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/.exec(raw);
  if (mdyText) {
    const mo = MONTH_NAME_MAP[mdyText[1].toLowerCase()];
    const d = Number(mdyText[2]);
    const y = Number(mdyText[3]);
    if (mo && isValidYMD(y, mo, d)) return partsToIsoDate({ year: y, month: mo, day: d });
  }

  const dmyText = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-]+(\d{2,4})/.exec(raw);
  if (dmyText) {
    const d = Number(dmyText[1]);
    const mo = MONTH_NAME_MAP[dmyText[2].toLowerCase()];
    const y = expandTwoDigitYear(Number(dmyText[3]));
    if (mo && isValidYMD(y, mo, d)) return partsToIsoDate({ year: y, month: mo, day: d });
  }

  // Fallback native parse converted to Africa/Cairo
  const parsed = new Date(raw);
  const parts = dateToCairoParts(parsed);
  return parts ? partsToIsoDate(parts) : null;
}

/**
 * Normalizes an Outbound timestamp cell to literal "YYYY-MM-DD HH:MM:SS".
 * Handles Excel serials, Date objects in Africa/Cairo, MM/DD/YYYY or DD/MM/YYYY AM/PM -> 24h, and ISO strings.
 */
export function parseOutboundTimestamp(value: unknown, dateOrder: DateOrder = 'MDY'): string | null {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'number') {
    const parts = excelSerialToParts(value);
    return parts ? partsToLiteralTimestamp(parts) : null;
  }

  if (value instanceof Date) {
    const parts = dateToCairoParts(value);
    return parts ? partsToLiteralTimestamp(parts) : null;
  }

  const raw = String(value).trim();
  if (!raw) return null;

  // Numeric string representing Excel serial
  if (/^\d{4,6}(\.\d+)?$/.test(raw)) {
    const parts = excelSerialToParts(Number(raw));
    if (parts) return partsToLiteralTimestamp(parts);
  }

  // ISO with explicit timezone (Z or +/-HH:MM) -> Africa/Cairo
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(raw)) {
    const d = new Date(raw.replace(' ', 'T'));
    const parts = dateToCairoParts(d);
    if (parts) return partsToLiteralTimestamp(parts);
  }

  // Naive ISO / literal: YYYY-MM-DD[T ]HH:MM(:SS)?(.sss)?
  const isoMatch =
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/.exec(
      raw,
    );
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const mo = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    const hh = isoMatch[4] !== undefined ? Number(isoMatch[4]) : 0;
    const mm = isoMatch[5] !== undefined ? Number(isoMatch[5]) : 0;
    const ss = isoMatch[6] !== undefined ? Number(isoMatch[6]) : 0;
    if (isValidYMD(y, mo, d) && hh >= 0 && hh <= 23 && mm <= 59 && ss <= 59) {
      return partsToLiteralTimestamp({ year: y, month: mo, day: d, hour: hh, minute: mm, second: ss });
    }
  }

  // MM/DD/YYYY or DD/MM/YYYY[,] [HH:MM[:SS] [AM|PM]] (matches "12/27/2026, 1:39:45 AM")
  const slashMatch =
    /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4}),?(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM))?)?$/i.exec(
      raw,
    );
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const y = expandTwoDigitYear(Number(slashMatch[3]));
    const rawH = slashMatch[4] !== undefined ? Number(slashMatch[4]) : 0;
    const mm = slashMatch[5] !== undefined ? Number(slashMatch[5]) : 0;
    const ss = slashMatch[6] !== undefined ? Number(slashMatch[6]) : 0;
    const meridiem = slashMatch[7];
    if (meridiem && (rawH < 1 || rawH > 12)) return null;
    const hh = to24Hour(rawH, meridiem);
    const mo = dateOrder === 'DMY' ? p2 : p1;
    const d = dateOrder === 'DMY' ? p1 : p2;
    if (isValidYMD(y, mo, d) && hh >= 0 && hh <= 23 && mm <= 59 && ss <= 59) {
      return partsToLiteralTimestamp({ year: y, month: mo, day: d, hour: hh, minute: mm, second: ss });
    }
    if (dateOrder === 'MDY' && p1 > 12 && isValidYMD(y, p2, p1) && hh >= 0 && hh <= 23 && mm <= 59 && ss <= 59) {
      return partsToLiteralTimestamp({ year: y, month: p2, day: p1, hour: hh, minute: mm, second: ss });
    }
    if (dateOrder === 'DMY' && p2 > 12 && isValidYMD(y, p1, p2) && hh >= 0 && hh <= 23 && mm <= 59 && ss <= 59) {
      return partsToLiteralTimestamp({ year: y, month: p1, day: p2, hour: hh, minute: mm, second: ss });
    }
  }

  // dd-MMM-yy or dd MMM yyyy (e.g. "27-Dec-26")
  const dmyText = /^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-]+(\d{2,4})$/.exec(raw);
  if (dmyText) {
    const d = Number(dmyText[1]);
    const mo = MONTH_NAME_MAP[dmyText[2].toLowerCase()];
    const y = expandTwoDigitYear(Number(dmyText[3]));
    if (mo && isValidYMD(y, mo, d)) {
      return partsToLiteralTimestamp({ year: y, month: mo, day: d, hour: 0, minute: 0, second: 0 });
    }
  }

  // Fallback native parse converted to Africa/Cairo
  const parsed = new Date(raw);
  const parts = dateToCairoParts(parsed);
  return parts ? partsToLiteralTimestamp(parts) : null;
}

/** Parses literal "YYYY-MM-DD HH:MM:SS" into a UTC-axis epoch in seconds for exact tie-break diffs. */
export function literalTimestampToEpochSec(ts: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(ts);
  if (!m) return 0;
  return Math.floor(
    Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])) /
      1000,
  );
}

/** Returns UTC-axis epoch in seconds for "YYYY-MM-DD 23:59:59". */
export function isoDateToEodEpochSec(isoDate: string): number {
  return literalTimestampToEpochSec(`${isoDate} 23:59:59`);
}

/** Returns UTC-axis epoch in ms for "YYYY-MM-DD 00:00:00" (for daySortTs). */
export function isoDateToSortTs(isoDate: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!m) return 0;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Converts "HH:MM:SS" to seconds since midnight [0..86399]. */
export function timeToSeconds(hhmmss: string): number {
  const m = /^(\d{2}):(\d{2}):(\d{2})$/.exec(hhmmss);
  if (!m) return 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** Formats seconds since midnight [0..86399] as "HH:MM:SS". */
export function secondsToHHMMSS(totalSec: number): string {
  const wrapped = ((Math.round(totalSec) % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;
  const hh = Math.floor(wrapped / 3600);
  const mm = Math.floor((wrapped % 3600) / 60);
  const ss = wrapped % 60;
  return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
}

/** Subtracts offsetSeconds from pickTime ("HH:MM:SS"), wrapping cleanly around midnight. */
export function subtractOffsetWrapMidnight(pickTime: string, offsetSeconds: number): string {
  const sec = timeToSeconds(pickTime);
  return secondsToHHMMSS(sec - offsetSeconds);
}

/** Returns today's ISO date in Africa/Cairo. */
export function getTodayCairoIso(): string {
  const parts = dateToCairoParts(new Date());
  return parts ? partsToIsoDate(parts) : new Date().toISOString().slice(0, 10);
}

/** Formats "YYYY-MM-DD" into "MMMM dd, yyyy" (exact Code.gs formatLiteralMonthDayYear_). */
export function formatLiteralMonthDayYear(isoDate: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${LONG_MONTHS[monthIdx]} ${pad2(Number(m[3]))}, ${m[1]}`;
}

/**
 * Strips any time/timestamp component from an Outbound column value and formats
 * it as date-only "dd-MMM-yy" (e.g. "27-Dec-26"), matching Ready_Builder exports.
 */
export function extractOutboundDateOnly(value: string): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const isoPrefix = /^(\d{4}-\d{2}-\d{2})(?:[T\s].*)?$/.exec(raw);
  if (isoPrefix) return formatDisplayDate(isoPrefix[1]);
  const parsedTs = parseOutboundTimestamp(raw);
  if (parsedTs) return formatDisplayDate(parsedTs.slice(0, 10));
  const parsedIso = parseConcessionIsoDate(raw);
  if (parsedIso) return formatDisplayDate(parsedIso);
  return raw;
}

