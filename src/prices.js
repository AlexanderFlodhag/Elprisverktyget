const TIME_ZONE = 'Europe/Stockholm';
const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const ORE_PER_SEK = 100;

/** Swedish electricity price areas, north to south. */
export const PRICE_AREAS = ['SE1', 'SE2', 'SE3', 'SE4'];

/** Whether tomorrow's prices are included, not published yet, or could not be fetched. */
export const TOMORROW_STATUS = Object.freeze({
  AVAILABLE: 'available',
  PENDING: 'pending',
  FAILED: 'failed',
});

/** Selectable run times in minutes: 15 min, 30 min, then 1–8 hours. */
export const DURATION_OPTIONS = [15, 30, ...Array.from({ length: 8 }, (_, index) => (index + 1) * 60)];

const DATE_PARTS_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const TIME_FORMAT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
});

const DAY_FORMAT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});

/**
 * Returns the calendar date in Swedish time for a given instant.
 * @param {Date} instant
 * @returns {{ year: number, month: number, day: number }}
 */
export function stockholmDate(instant) {
  const parts = DATE_PARTS_FORMAT.formatToParts(instant);
  const read = (type) => Number(parts.find((part) => part.type === type).value);
  return { year: read('year'), month: read('month'), day: read('day') };
}

/**
 * Returns the calendar date after the given one. Works on calendar
 * dates rather than adding 24 hours, so DST changes do not matter.
 * @param {{ year: number, month: number, day: number }} date
 * @returns {{ year: number, month: number, day: number }}
 */
export function nextDate({ year, month, day }) {
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

/**
 * Converts raw API entries into intervals with Date objects and
 * prices in öre/kWh, sorted by start time.
 * @param {Array<{ time_start: string, time_end: string, SEK_per_kWh: number }>} raw
 * @returns {Array<{ start: Date, end: Date, orePerKwh: number }>}
 * @throws {TypeError} If the data is not an array or an entry is invalid.
 */
export function normalizeIntervals(raw) {
  if (!Array.isArray(raw)) {
    throw new TypeError('Price data must be an array');
  }
  return raw.map(toInterval).sort(byStart);
}

function toInterval(entry) {
  const start = new Date(entry?.time_start);
  const end = new Date(entry?.time_end);
  const sekPerKwh = entry?.SEK_per_kWh;
  if (!isValidDate(start) || !isValidDate(end) || end <= start || !Number.isFinite(sekPerKwh)) {
    throw new TypeError(`Invalid price interval: ${JSON.stringify(entry)}`);
  }
  return { start, end, orePerKwh: sekPerKwh * ORE_PER_SEK };
}

function isValidDate(date) {
  return !Number.isNaN(date.getTime());
}

function byStart(a, b) {
  return a.start - b.start;
}

/**
 * Combines today's and (if published) tomorrow's intervals into one list.
 * @param {Array<{ start: Date, end: Date, orePerKwh: number }>} today
 * @param {Array<{ start: Date, end: Date, orePerKwh: number }> | null} tomorrow
 * @returns {Array<{ start: Date, end: Date, orePerKwh: number }>}
 */
export function mergeDays(today, tomorrow) {
  return [...today, ...(tomorrow ?? [])].sort(byStart);
}

/**
 * Finds the continuous window of the given length with the lowest
 * time-weighted average price. Windows start on an interval boundary
 * that is not before `now`, and never span gaps in the data.
 * @param {Array<{ start: Date, end: Date, orePerKwh: number }>} intervals Sorted by start.
 * @param {number} durationMinutes
 * @param {Date} now
 * @returns {{ start: Date, end: Date, averageOre: number } | null} Null if no window fits.
 * @throws {RangeError} If the duration is not a positive number.
 */
export function findCheapestWindow(intervals, durationMinutes, now) {
  if (!(durationMinutes > 0)) {
    throw new RangeError(`Duration must be positive, got ${durationMinutes}`);
  }
  const durationMs = durationMinutes * MS_PER_MINUTE;
  return intervals.reduce((best, interval, index) => {
    if (interval.start < now) {
      return best;
    }
    const averageOre = windowAverage(intervals, index, durationMs);
    if (averageOre === null || (best !== null && best.averageOre <= averageOre)) {
      return best;
    }
    const end = new Date(interval.start.getTime() + durationMs);
    return { start: interval.start, end, averageOre };
  }, null);
}

function windowAverage(intervals, startIndex, durationMs) {
  const windowStart = intervals[startIndex].start.getTime();
  const windowEnd = windowStart + durationMs;
  let coveredUntil = windowStart;
  let weightedSum = 0;
  for (let index = startIndex; index < intervals.length && coveredUntil < windowEnd; index += 1) {
    const interval = intervals[index];
    if (interval.start.getTime() !== coveredUntil) {
      return null;
    }
    const segmentEnd = Math.min(interval.end.getTime(), windowEnd);
    weightedSum += (segmentEnd - coveredUntil) * interval.orePerKwh;
    coveredUntil = segmentEnd;
  }
  return coveredUntil === windowEnd ? weightedSum / durationMs : null;
}

/**
 * Groups intervals by clock hour and returns the time-weighted average
 * price per hour. Swedish UTC offsets are whole hours, so UTC hours and
 * Swedish hours line up.
 * @param {Array<{ start: Date, end: Date, orePerKwh: number }>} intervals Sorted by start.
 * @returns {Array<{ start: Date, end: Date, orePerKwh: number }>}
 */
export function aggregateHourly(intervals) {
  const groups = new Map();
  intervals.forEach((interval) => {
    const hourKey = Math.floor(interval.start.getTime() / MS_PER_HOUR);
    groups.set(hourKey, [...(groups.get(hourKey) ?? []), interval]);
  });
  return [...groups.values()].map(combineIntervals);
}

function combineIntervals(group) {
  const totalMs = group.reduce((sum, interval) => sum + durationOf(interval), 0);
  const weightedSum = group.reduce((sum, interval) => sum + durationOf(interval) * interval.orePerKwh, 0);
  return { start: group[0].start, end: group[group.length - 1].end, orePerKwh: weightedSum / totalMs };
}

function durationOf(interval) {
  return interval.end.getTime() - interval.start.getTime();
}

/**
 * Tells whether two time ranges overlap.
 * @param {{ start: Date, end: Date }} a
 * @param {{ start: Date, end: Date }} b
 * @returns {boolean}
 */
export function overlaps(a, b) {
  return a.start < b.end && b.start < a.end;
}

/**
 * Tells whether two instants fall on the same Swedish calendar date.
 * @param {Date} a
 * @param {Date} b
 * @returns {boolean}
 */
export function isSameStockholmDay(a, b) {
  return isSameDate(stockholmDate(a), stockholmDate(b));
}

function isSameDate(a, b) {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}

/**
 * Formats a price in öre/kWh as a whole number.
 * @param {number} orePerKwh
 * @returns {string} E.g. "48".
 */
export function formatOre(orePerKwh) {
  return String(Math.round(orePerKwh) || 0);
}

/**
 * Formats the clock time of an instant in Swedish time.
 * @param {Date} instant
 * @returns {string} E.g. "02:00".
 */
export function formatTime(instant) {
  return TIME_FORMAT.format(instant);
}

/**
 * Describes which day an instant is on, relative to `now`.
 * @param {Date} instant
 * @param {Date} now
 * @returns {string} "idag", "imorgon" or e.g. "onsdag 16 december".
 */
export function formatDay(instant, now) {
  const day = stockholmDate(instant);
  const today = stockholmDate(now);
  if (isSameDate(day, today)) {
    return 'idag';
  }
  if (isSameDate(day, nextDate(today))) {
    return 'imorgon';
  }
  return DAY_FORMAT.format(instant);
}

/**
 * Formats a run time in Swedish.
 * @param {number} minutes
 * @returns {string} E.g. "30 min", "1 timme", "3 timmar".
 */
export function formatDuration(minutes) {
  if (minutes < 60 || minutes % 60 !== 0) {
    return `${minutes} min`;
  }
  const hours = minutes / 60;
  return hours === 1 ? '1 timme' : `${hours} timmar`;
}
