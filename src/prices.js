const TIME_ZONE = 'Europe/Stockholm';
const MS_PER_MINUTE = 60 * 1000;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const ORE_PER_SEK = 100;

/** Swedish electricity price areas, north to south. */
export const PRICE_AREAS = ['SE1', 'SE2', 'SE3', 'SE4'];

/** Lowest bar height in the chart, so zero and negative prices stay visible. */
const MIN_BAR_RATIO = 0.02;
const HOUR_LABEL_EVERY = 3;

/** @typedef {{ start: Date, end: Date, orePerKwh: number }} PriceInterval */
/** @typedef {{ start: Date, end: Date, averageOre: number }} PriceWindow */
/** @typedef {'available' | 'pending' | 'failed'} TomorrowStatus */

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

const HOUR_FORMAT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TIME_ZONE,
  hour: '2-digit',
});

const DAY_FORMAT =new Intl.DateTimeFormat('sv-SE', {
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
 * @param {Array<{ time_start: string, time_end: string, SEK_per_kWh: number }>} apiEntries
 * @returns {PriceInterval[]}
 * @throws {TypeError} If the data is not an array or an entry is invalid.
 */
export function normalizeIntervals(apiEntries) {
  if (!Array.isArray(apiEntries)) {
    throw new TypeError('Price data must be an array');
  }
  return apiEntries.map(toInterval).sort(byStart);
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
 * @param {PriceInterval[]} todayIntervals
 * @param {PriceInterval[] | null} tomorrowIntervals
 * @returns {PriceInterval[]}
 */
export function mergeDays(todayIntervals, tomorrowIntervals) {
  return [...todayIntervals, ...(tomorrowIntervals ?? [])].sort(byStart);
}

/**
 * Finds the continuous window of the given length with the lowest
 * time-weighted average price. Windows start on an interval boundary
 * that is not before `now`, and never span gaps in the data.
 * @param {PriceInterval[]} intervals Sorted by start.
 * @param {number} durationMinutes
 * @param {Date} now
 * @returns {PriceWindow | null} Null if no window fits.
 * @throws {RangeError} If the duration is not a positive number.
 */
export function findCheapestWindow(intervals, durationMinutes, now) {
  if (!isPositiveNumber(durationMinutes)) {
    throw new RangeError(`Duration must be positive, got ${durationMinutes}`);
  }
  const durationMs = durationMinutes * MS_PER_MINUTE;
  return intervals
    .map((interval, index) => (interval.start < now ? null : windowStartingAt(intervals, index, durationMs)))
    .filter((window) => window !== null)
    .reduce(cheaperWindow, null);
}

function isPositiveNumber(value) {
  return Number.isFinite(value) && value > 0;
}

function cheaperWindow(cheapestSoFar, candidate) {
  return cheapestSoFar === null || candidate.averageOre < cheapestSoFar.averageOre ? candidate : cheapestSoFar;
}

function windowStartingAt(intervals, startIndex, durationMs) {
  const start = intervals[startIndex].start;
  const end = new Date(start.getTime() + durationMs);
  const windowIntervals = intervalsStartingBefore(intervals.slice(startIndex), end);
  if (!coversWithoutGaps(windowIntervals, end)) {
    return null;
  }
  return { start, end, averageOre: weightedAverageOre(windowIntervals, start, end) };
}

function intervalsStartingBefore(intervals, end) {
  const firstAfterEnd = intervals.findIndex((interval) => interval.start >= end);
  return firstAfterEnd === -1 ? intervals : intervals.slice(0, firstAfterEnd);
}

function coversWithoutGaps(windowIntervals, end) {
  const isContinuous = windowIntervals.every(
    (interval, index) => index === 0 || interval.start.getTime() === windowIntervals[index - 1].end.getTime(),
  );
  return isContinuous && windowIntervals.at(-1).end >= end;
}

function weightedAverageOre(windowIntervals, start, end) {
  const weightedSum = windowIntervals.reduce((sum, interval) => {
    const usedMs = Math.min(interval.end.getTime(), end.getTime()) - interval.start.getTime();
    return sum + usedMs * interval.orePerKwh;
  }, 0);
  return weightedSum / (end.getTime() - start.getTime());
}

/**
 * Groups intervals by clock hour and returns the time-weighted average
 * price per hour. Swedish UTC offsets are whole hours, so UTC hours and
 * Swedish hours line up.
 * @param {PriceInterval[]} intervals Sorted by start.
 * @returns {PriceInterval[]}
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
 * Describes how each bar in the price chart is drawn.
 * @param {PriceInterval[]} hours One interval per hour, sorted by start.
 * @param {PriceWindow | null} cheapestWindow
 * @param {Date} now
 * @returns {Array<{ interval: PriceInterval, heightRatio: number, isPast: boolean,
 *   isCheapest: boolean, isNewDay: boolean, hourLabel: string }>} hourLabel is "" on unlabelled bars.
 */
export function toChartBars(hours, cheapestWindow, now) {
  const maxOre = Math.max(0, ...hours.map((hour) => hour.orePerKwh));
  return hours.map((hour, index) => ({
    interval: hour,
    heightRatio: barHeightRatio(hour.orePerKwh, maxOre),
    isPast: hour.end <= now,
    isCheapest: cheapestWindow !== null && overlaps(hour, cheapestWindow),
    isNewDay: index > 0 && !isSameStockholmDay(hour.start, hours[index - 1].start),
    hourLabel: index % HOUR_LABEL_EVERY === 0 ? formatHour(hour.start) : '',
  }));
}

function barHeightRatio(orePerKwh, maxOre) {
  if (maxOre <= 0) {
    return MIN_BAR_RATIO;
  }
  return Math.max(MIN_BAR_RATIO, orePerKwh / maxOre);
}

/**
 * Formats a price in öre/kWh as a whole number.
 * @param {number} orePerKwh
 * @returns {string} E.g. "48".
 */
export function formatOre(orePerKwh) {
  const rounded = Math.round(orePerKwh);
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/**
 * Formats the clock hour of an instant in Swedish time.
 * @param {Date} instant
 * @returns {string} E.g. "02".
 */
export function formatHour(instant) {
  return HOUR_FORMAT.format(instant);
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
