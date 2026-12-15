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
 * Fetches today's prices, and tomorrow's if published, for one area.
 * @param {string} area
 * @param {Date} now
 * @returns {Promise<{ intervals: Array<{ start: Date, end: Date, orePerKwh: number }>, tomorrowAvailable: boolean }>}
 * @throws {PriceApiError} If today's prices cannot be fetched.
 */
async function loadPrices(area, now) {
  const today = stockholmDate(now);
  const [todayRaw, tomorrowRaw] = await Promise.all([
    fetchDayPrices(today, area),
    fetchDayPrices(nextDate(today), area),
  ]);
  if (todayRaw === null) {
    throw new PriceApiError(TODAY_MISSING_MESSAGE);
  }
  const tomorrow = tomorrowRaw === null ? null : normalizeIntervals(tomorrowRaw);
  return { intervals: mergeDays(normalizeIntervals(todayRaw), tomorrow), tomorrowAvailable: tomorrow !== null };
}

function showPrices({ intervals, tomorrowAvailable }, durationMinutes, now) {
  const cheapest = findCheapestWindow(intervals, durationMinutes, now);
  renderCheapestWindow(cheapest, { durationMinutes, tomorrowAvailable, now });
  renderPriceChart(aggregateHourly(intervals), cheapest, now);
  renderTomorrowStatus(tomorrowAvailable);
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
