import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateHourly,
  findCheapestWindow,
  formatDay,
  formatDuration,
  formatHour,
  formatOre,
  formatTime,
  isSameStockholmDay,
  mergeDays,
  nextDate,
  normalizeIntervals,
  overlaps,
  stockholmDate,
  toChartBars,
} from '../src/prices.js';

const QUARTER_MS = 15 * 60 * 1000;

/**
 * Builds raw API entries of 15 minutes each, starting at a UTC instant.
 * @param {string} startIso
 * @param {number[]} sekPrices One price per interval.
 */
function rawQuarters(startIso, sekPrices) {
  const startMs = Date.parse(startIso);
  return sekPrices.map((sek, index) => ({
    time_start: new Date(startMs + index * QUARTER_MS).toISOString(),
    time_end: new Date(startMs + (index + 1) * QUARTER_MS).toISOString(),
    SEK_per_kWh: sek,
  }));
}

/** Same price for every interval, except `cheap` at the given indexes. */
function pricesWithCheapRange(count, fromIndex, toIndex, cheap = 0.1, normal = 1) {
  return Array.from({ length: count }, (_, index) => (index >= fromIndex && index < toIndex ? cheap : normal));
}

// 2026-12-14 is a normal winter day (CET, UTC+1): midnight is 23:00Z the day before.
const WINTER_MIDNIGHT = '2026-12-13T23:00:00Z';
const WINTER_MORNING = new Date('2026-12-13T22:00:00Z');

describe('normalizeIntervals', () => {
  test('converts SEK to öre and parses times with offsets', () => {
    const intervals = normalizeIntervals([
      { time_start: '2026-12-14T00:00:00+01:00', time_end: '2026-12-14T00:15:00+01:00', SEK_per_kWh: 0.4812 },
    ]);
    assert.equal(intervals.length, 1);
    assert.equal(intervals[0].start.toISOString(), '2026-12-13T23:00:00.000Z');
    assert.equal(intervals[0].end.toISOString(), '2026-12-13T23:15:00.000Z');
    assert.ok(Math.abs(intervals[0].orePerKwh - 48.12) < 1e-9);
  });

  test('sorts intervals by start time', () => {
    const raw = rawQuarters(WINTER_MIDNIGHT, [1, 2, 3]).reverse();
    const starts = normalizeIntervals(raw).map((interval) => interval.start.getTime());
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));
  });

  test('returns an empty list for empty data', () => {
    assert.deepEqual(normalizeIntervals([]), []);
  });

  test('throws on data that is not an array', () => {
    assert.throws(() => normalizeIntervals(null), TypeError);
    assert.throws(() => normalizeIntervals({}), TypeError);
  });

  test('throws on entries with missing or invalid fields', () => {
    assert.throws(() => normalizeIntervals([{ time_start: 'x', time_end: 'y', SEK_per_kWh: 1 }]), TypeError);
    assert.throws(
      () => normalizeIntervals([{ time_start: '2026-12-14T00:00:00Z', time_end: '2026-12-14T00:15:00Z' }]),
      TypeError,
    );
    assert.throws(
      () => normalizeIntervals([{ time_start: '2026-12-14T00:15:00Z', time_end: '2026-12-14T00:00:00Z', SEK_per_kWh: 1 }]),
      TypeError,
    );
  });
});

describe('findCheapestWindow', () => {
  test('finds the cheapest 3-hour window on a normal 96-interval day', () => {
    // Cheap from 02:00 to 05:00 local time (intervals 8–19).
    const intervals = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, pricesWithCheapRange(96, 8, 20)));
    assert.equal(intervals.length, 96);

    const window = findCheapestWindow(intervals, 180, WINTER_MORNING);

    assert.equal(formatTime(window.start), '02:00');
    assert.equal(formatTime(window.end), '05:00');
    assert.ok(Math.abs(window.averageOre - 10) < 1e-9);
  });

  test('handles a 92-interval day when clocks spring forward', () => {
    // 2026-03-29: 00:00 CET is 23:00Z, next midnight (CEST) is 22:00Z.
    const prices = pricesWithCheapRange(92, 6, 14);
    const intervals = normalizeIntervals(rawQuarters('2026-03-28T23:00:00Z', prices));
    assert.equal(intervals.length, 92);
    assert.equal(intervals[91].end.toISOString(), '2026-03-29T22:00:00.000Z');

    const window = findCheapestWindow(intervals, 120, new Date('2026-03-28T22:00:00Z'));

    // 01:30 CET, then clocks jump from 02:00 to 03:00, so it ends at 04:30 CEST.
    assert.equal(formatTime(window.start), '01:30');
    assert.equal(formatTime(window.end), '04:30');
    assert.equal(window.end - window.start, 120 * 60 * 1000);
    assert.ok(Math.abs(window.averageOre - 10) < 1e-9);
  });

  test('handles a 100-interval day when clocks fall back', () => {
    // 2026-10-25: 00:00 CEST is 22:00Z the day before, next midnight (CET) is 23:00Z.
    const prices = pricesWithCheapRange(100, 92, 100);
    const intervals = normalizeIntervals(rawQuarters('2026-10-24T22:00:00Z', prices));
    assert.equal(intervals.length, 100);
    assert.equal(intervals[99].end.toISOString(), '2026-10-25T23:00:00.000Z');

    const window = findCheapestWindow(intervals, 120, new Date('2026-10-24T21:00:00Z'));

    assert.equal(formatTime(window.start), '22:00');
    assert.equal(formatTime(window.end), '00:00');
    assert.ok(Math.abs(window.averageOre - 10) < 1e-9);
  });

  test('returns null when the window is longer than the available data', () => {
    const intervals = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, pricesWithCheapRange(8, 0, 0)));
    assert.equal(findCheapestWindow(intervals, 180, WINTER_MORNING), null);
  });

  test('returns null when there is no data', () => {
    assert.equal(findCheapestWindow([], 60, WINTER_MORNING), null);
  });

  test('returns null when the remaining part of the day is too short', () => {
    const intervals = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, pricesWithCheapRange(96, 0, 0)));
    const lateEvening = new Date('2026-12-14T21:30:00Z'); // 22:30 local
    assert.equal(findCheapestWindow(intervals, 120, lateEvening), null);
  });

  test('never starts a window before now', () => {
    // Cheapest at 02:00, but it is already 12:00 local time.
    const prices = pricesWithCheapRange(96, 8, 20).map((sek, index) => (index >= 72 ? 0.5 : sek));
    const intervals = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, prices));
    const noon = new Date('2026-12-14T11:00:00Z');

    const window = findCheapestWindow(intervals, 60, noon);

    assert.ok(window.start >= noon);
    assert.equal(formatTime(window.start), '18:00');
    assert.ok(Math.abs(window.averageOre - 50) < 1e-9);
  });

  test('allows a window that starts exactly now', () => {
    const intervals = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, pricesWithCheapRange(8, 0, 4)));
    const window = findCheapestWindow(intervals, 60, intervals[0].start);
    assert.equal(window.start.getTime(), intervals[0].start.getTime());
  });

  test('finds a window across midnight when tomorrow is published', () => {
    // Today: cheap 23:00–24:00. Tomorrow: cheap 00:00–01:00.
    const today = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, pricesWithCheapRange(96, 92, 96)));
    const tomorrow = normalizeIntervals(rawQuarters('2026-12-14T23:00:00Z', pricesWithCheapRange(96, 0, 4)));
    const evening = new Date('2026-12-14T19:00:00Z');

    const window = findCheapestWindow(mergeDays(today, tomorrow), 120, evening);

    assert.equal(formatTime(window.start), '23:00');
    assert.equal(formatTime(window.end), '01:00');
    assert.ok(Math.abs(window.averageOre - 10) < 1e-9);
  });

  test('does not span a gap in the data', () => {
    // Two cheap hours separated by a missing hour.
    const first = rawQuarters(WINTER_MIDNIGHT, [0.1, 0.1, 0.1, 0.1]);
    const second = rawQuarters('2026-12-14T01:00:00Z', [0.1, 0.1, 0.1, 0.1, 1, 1, 1, 1]);
    const intervals = normalizeIntervals([...first, ...second]);

    const window = findCheapestWindow(intervals, 120, WINTER_MORNING);

    assert.equal(window.start.toISOString(), '2026-12-14T01:00:00.000Z');
    assert.ok(Math.abs(window.averageOre - 55) < 1e-9);
  });

  test('weights the average by interval length', () => {
    const intervals = normalizeIntervals([
      { time_start: '2026-12-14T00:00:00Z', time_end: '2026-12-14T01:00:00Z', SEK_per_kWh: 1 },
      ...rawQuarters('2026-12-14T01:00:00Z', [0.2]),
    ]);

    const window = findCheapestWindow(intervals, 75, new Date('2026-12-14T00:00:00Z'));

    // (60 min × 100 + 15 min × 20) / 75 min = 84
    assert.ok(Math.abs(window.averageOre - 84) < 1e-9);
  });

  test('counts only the used part of the last interval', () => {
    const intervals = normalizeIntervals([
      { time_start: '2026-12-14T00:00:00Z', time_end: '2026-12-14T01:00:00Z', SEK_per_kWh: 0.1 },
      { time_start: '2026-12-14T01:00:00Z', time_end: '2026-12-14T02:00:00Z', SEK_per_kWh: 0.4 },
    ]);

    const window = findCheapestWindow(intervals, 90, new Date('2026-12-14T00:00:00Z'));

    // (60 min × 10 + 30 min × 40) / 90 min = 20
    assert.ok(Math.abs(window.averageOre - 20) < 1e-9);
    assert.equal(window.end.toISOString(), '2026-12-14T01:30:00.000Z');
  });

  test('picks the earliest window when prices are equal', () => {
    const intervals = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, pricesWithCheapRange(16, 0, 0)));
    const window = findCheapestWindow(intervals, 60, WINTER_MORNING);
    assert.equal(window.start.getTime(), intervals[0].start.getTime());
  });

  test('handles negative prices', () => {
    const intervals = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, [0.5, 0.5, -0.2, -0.2, 0.5]));
    const window = findCheapestWindow(intervals, 30, WINTER_MORNING);
    assert.equal(window.start.getTime(), intervals[2].start.getTime());
    assert.ok(Math.abs(window.averageOre + 20) < 1e-9);
  });

  test('throws on a duration that is not positive', () => {
    assert.throws(() => findCheapestWindow([], 0, WINTER_MORNING), RangeError);
    assert.throws(() => findCheapestWindow([], -15, WINTER_MORNING), RangeError);
    assert.throws(() => findCheapestWindow([], Number.NaN, WINTER_MORNING), RangeError);
    assert.throws(() => findCheapestWindow([], Number.POSITIVE_INFINITY, WINTER_MORNING), RangeError);
  });
});

describe('mergeDays', () => {
  test('returns only today when tomorrow is not published', () => {
    const today = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, [1, 2]));
    assert.deepEqual(mergeDays(today, null), today);
  });

  test('appends tomorrow in time order', () => {
    const today = normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, [1, 2]));
    const tomorrow = normalizeIntervals(rawQuarters('2026-12-14T23:00:00Z', [3]));
    const merged = mergeDays(tomorrow, today);
    assert.deepEqual(merged.map((interval) => interval.orePerKwh), [100, 200, 300]);
  });
});

describe('aggregateHourly', () => {
  test('turns 96 quarters into 24 hours with average prices', () => {
    const prices = Array.from({ length: 96 }, (_, index) => [0.1, 0.2, 0.3, 0.4][index % 4]);
    const hours = aggregateHourly(normalizeIntervals(rawQuarters(WINTER_MIDNIGHT, prices)));
    assert.equal(hours.length, 24);
    assert.ok(Math.abs(hours[0].orePerKwh - 25) < 1e-9);
    assert.equal(hours[0].end - hours[0].start, 60 * 60 * 1000);
  });

  test('gives 23 hours on a 92-interval day and 25 on a 100-interval day', () => {
    const spring = normalizeIntervals(rawQuarters('2026-03-28T23:00:00Z', Array(92).fill(1)));
    const autumn = normalizeIntervals(rawQuarters('2026-10-24T22:00:00Z', Array(100).fill(1)));
    assert.equal(aggregateHourly(spring).length, 23);
    assert.equal(aggregateHourly(autumn).length, 25);
  });

  test('keeps hourly data as it is', () => {
    const intervals = normalizeIntervals([
      { time_start: '2026-12-14T00:00:00Z', time_end: '2026-12-14T01:00:00Z', SEK_per_kWh: 0.5 },
    ]);
    assert.deepEqual(aggregateHourly(intervals), intervals);
  });

  test('returns an empty list for empty data', () => {
    assert.deepEqual(aggregateHourly([]), []);
  });
});

describe('toChartBars', () => {
  const hourly = (startIso, sekPrices) => aggregateHourly(normalizeIntervals(
    sekPrices.map((sek, index) => ({
      time_start: new Date(Date.parse(startIso) + index * 60 * 60 * 1000).toISOString(),
      time_end: new Date(Date.parse(startIso) + (index + 1) * 60 * 60 * 1000).toISOString(),
      SEK_per_kWh: sek,
    })),
  ));

  test('returns an empty list for empty data', () => {
    assert.deepEqual(toChartBars([], null, WINTER_MORNING), []);
  });

  test('marks past hours and the cheapest window', () => {
    // 00:00–04:00 local time, now is 01:30, cheapest window 02:00–03:00.
    const hours = hourly(WINTER_MIDNIGHT, [1, 1, 0.1, 1]);
    const now = new Date('2026-12-14T00:30:00Z');
    const cheapestWindow = { start: hours[2].start, end: hours[2].end, averageOre: 10 };

    const bars = toChartBars(hours, cheapestWindow, now);

    assert.deepEqual(bars.map((bar) => bar.isPast), [true, false, false, false]);
    assert.deepEqual(bars.map((bar) => bar.isCheapest), [false, false, true, false]);
  });

  test('marks no bar as cheapest when there is no window', () => {
    const bars = toChartBars(hourly(WINTER_MIDNIGHT, [1, 2]), null, WINTER_MORNING);
    assert.ok(bars.every((bar) => !bar.isCheapest));
  });

  test('marks the first hour of a new Swedish day', () => {
    // 22:00–02:00 local time.
    const bars = toChartBars(hourly('2026-12-14T21:00:00Z', [1, 1, 1, 1]), null, WINTER_MORNING);
    assert.deepEqual(bars.map((bar) => bar.isNewDay), [false, false, true, false]);
  });

  test('scales heights to the most expensive hour, with a visible minimum', () => {
    const bars = toChartBars(hourly(WINTER_MIDNIGHT, [2, 1, 0, -0.5]), null, WINTER_MORNING);
    assert.deepEqual(bars.map((bar) => bar.heightRatio), [1, 0.5, 0.02, 0.02]);
  });

  test('uses the minimum height when no price is positive', () => {
    const bars = toChartBars(hourly(WINTER_MIDNIGHT, [0, -1]), null, WINTER_MORNING);
    assert.deepEqual(bars.map((bar) => bar.heightRatio), [0.02, 0.02]);
  });

  test('labels every third hour with its Swedish clock hour', () => {
    const bars = toChartBars(hourly(WINTER_MIDNIGHT, [1, 1, 1, 1, 1, 1, 1]), null, WINTER_MORNING);
    assert.deepEqual(bars.map((bar) => bar.hourLabel), ['00', '', '', '03', '', '', '06']);
  });
});

describe('dates', () => {
  test('stockholmDate uses Swedish time, not UTC', () => {
    assert.deepEqual(stockholmDate(new Date('2026-12-31T23:30:00Z')), { year: 2027, month: 1, day: 1 });
    assert.deepEqual(stockholmDate(new Date('2026-06-30T22:30:00Z')), { year: 2026, month: 7, day: 1 });
    assert.deepEqual(stockholmDate(new Date('2026-06-30T21:30:00Z')), { year: 2026, month: 6, day: 30 });
  });

  test('nextDate moves over month, year and leap day boundaries', () => {
    assert.deepEqual(nextDate({ year: 2026, month: 12, day: 31 }), { year: 2027, month: 1, day: 1 });
    assert.deepEqual(nextDate({ year: 2028, month: 2, day: 28 }), { year: 2028, month: 2, day: 29 });
    assert.deepEqual(nextDate({ year: 2026, month: 2, day: 28 }), { year: 2026, month: 3, day: 1 });
    assert.deepEqual(nextDate({ year: 2026, month: 3, day: 28 }), { year: 2026, month: 3, day: 29 });
  });

  test('isSameStockholmDay compares Swedish calendar dates', () => {
    assert.equal(isSameStockholmDay(new Date('2026-12-13T23:00:00Z'), new Date('2026-12-14T22:59:00Z')), true);
    assert.equal(isSameStockholmDay(new Date('2026-12-13T22:59:00Z'), new Date('2026-12-13T23:00:00Z')), false);
  });

  test('overlaps detects shared time only', () => {
    const range = (from, to) => ({ start: new Date(from), end: new Date(to) });
    assert.equal(overlaps(range('2026-12-14T01:00Z', '2026-12-14T02:00Z'), range('2026-12-14T01:30Z', '2026-12-14T03:00Z')), true);
    assert.equal(overlaps(range('2026-12-14T01:00Z', '2026-12-14T02:00Z'), range('2026-12-14T02:00Z', '2026-12-14T03:00Z')), false);
  });
});

describe('formatting', () => {
  test('formatOre rounds to whole öre', () => {
    assert.equal(formatOre(48.4), '48');
    assert.equal(formatOre(48.5), '49');
    assert.equal(formatOre(-3.2), '-3');
    assert.equal(formatOre(-0.3), '0');
  });

  test('formatHour shows the Swedish clock hour', () => {
    assert.equal(formatHour(new Date('2026-12-14T01:00:00Z')), '02');
    assert.equal(formatHour(new Date('2026-07-01T22:30:00Z')), '00');
  });

  test('formatTime shows Swedish local time', () => {
    assert.equal(formatTime(new Date('2026-12-14T01:00:00Z')), '02:00');
    assert.equal(formatTime(new Date('2026-07-01T01:15:00Z')), '03:15');
  });

  test('formatDay names today and tomorrow', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    assert.equal(formatDay(new Date('2026-12-14T22:00:00Z'), now), 'idag');
    assert.equal(formatDay(new Date('2026-12-14T23:00:00Z'), now), 'imorgon');
    assert.match(formatDay(new Date('2026-12-16T12:00:00Z'), now), /16 december/);
  });

  test('formatDuration uses Swedish units', () => {
    assert.equal(formatDuration(15), '15 min');
    assert.equal(formatDuration(60), '1 timme');
    assert.equal(formatDuration(180), '3 timmar');
    assert.equal(formatDuration(90), '90 min');
  });
});
