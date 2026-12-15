import { fetchDayPrices, PriceApiError } from './api.js';
import {
  aggregateHourly,
  DURATION_OPTIONS,
  findCheapestWindow,
  mergeDays,
  nextDate,
  normalizeIntervals,
  PRICE_AREAS,
  stockholmDate,
  TOMORROW_STATUS,
} from './prices.js';
import {
  onSelectionChange,
  readSelection,
  renderAreaOptions,
  renderCheapestWindow,
  renderDurationOptions,
  renderError,
  renderLoading,
  renderPriceChart,
  renderPrompt,
  renderTomorrowStatus,
} from './render.js';

const DEFAULT_DURATION_MINUTES = 180;
const GENERIC_ERROR_MESSAGE = 'Något gick fel när elpriserna skulle visas. Ladda om sidan och försök igen.';
const TODAY_MISSING_MESSAGE = 'Dagens elpriser finns inte tillgängliga just nu. Försök igen om en stund.';

/**
 * Fetches today's prices for one area.
 * @param {{ year: number, month: number, day: number }} date
 * @param {string} area
 * @returns {Promise<Array<{ start: Date, end: Date, orePerKwh: number }>>}
 * @throws {PriceApiError} If today's prices cannot be fetched or are not published.
 */
async function loadToday(date, area) {
  const raw = await fetchDayPrices(date, area);
  if (raw === null) {
    throw new PriceApiError(TODAY_MISSING_MESSAGE);
  }
  return normalizeIntervals(raw);
}

/**
 * Fetches tomorrow's prices for one area. Tomorrow is optional, so a
 * failure is logged and reported as a status instead of thrown.
 * @param {{ year: number, month: number, day: number }} date
 * @param {string} area
 * @returns {Promise<{ status: string, intervals: Array<{ start: Date, end: Date, orePerKwh: number }> }>}
 */
async function loadTomorrow(date, area) {
  try {
    const raw = await fetchDayPrices(date, area);
    if (raw === null) {
      return { status: TOMORROW_STATUS.PENDING, intervals: [] };
    }
    return { status: TOMORROW_STATUS.AVAILABLE, intervals: normalizeIntervals(raw) };
  } catch (error) {
    console.error(error);
    return { status: TOMORROW_STATUS.FAILED, intervals: [] };
  }
}

/**
 * Fetches today's prices, and tomorrow's if available, for one area.
 * @param {string} area
 * @param {Date} now
 * @returns {Promise<{ intervals: Array<{ start: Date, end: Date, orePerKwh: number }>, tomorrowStatus: string }>}
 * @throws {PriceApiError} If today's prices cannot be fetched.
 */
async function loadPrices(area, now) {
  const today = stockholmDate(now);
  const [todayIntervals, tomorrow] = await Promise.all([
    loadToday(today, area),
    loadTomorrow(nextDate(today), area),
  ]);
  return { intervals: mergeDays(todayIntervals, tomorrow.intervals), tomorrowStatus: tomorrow.status };
}

function showPrices({ intervals, tomorrowStatus }, durationMinutes, now) {
  const cheapest = findCheapestWindow(intervals, durationMinutes, now);
  renderCheapestWindow(cheapest, { durationMinutes, tomorrowStatus, now });
  renderPriceChart(aggregateHourly(intervals), cheapest, now);
  renderTomorrowStatus(tomorrowStatus);
}

function toUserMessage(error) {
  return error instanceof PriceApiError ? error.message : GENERIC_ERROR_MESSAGE;
}

/**
 * Creates the update handler. Only the latest request is rendered, so a
 * slow response cannot overwrite the result of a newer choice.
 * @returns {() => Promise<void>}
 */
function createUpdater() {
  let latestRequest = 0;
  return async function update() {
    latestRequest += 1;
    const request = latestRequest;
    const { area, durationMinutes } = readSelection();
    if (!area) {
      renderPrompt();
      return;
    }
    const now = new Date();
    renderLoading();
    try {
      const prices = await loadPrices(area, now);
      if (request === latestRequest) {
        showPrices(prices, durationMinutes, now);
      }
    } catch (error) {
      console.error(error);
      if (request === latestRequest) {
        renderError(toUserMessage(error));
      }
    }
  };
}

function start() {
  renderAreaOptions(PRICE_AREAS);
  renderDurationOptions(DURATION_OPTIONS, DEFAULT_DURATION_MINUTES);
  const update = createUpdater();
  onSelectionChange(update);
  update();
}

start();
