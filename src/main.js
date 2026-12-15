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
  toChartBars,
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

/** @typedef {import('./prices.js').PriceInterval} PriceInterval */
/** @typedef {import('./prices.js').TomorrowStatus} TomorrowStatus */

/**
 * Fetches today's prices for one area.
 * @param {{ year: number, month: number, day: number }} todayDate
 * @param {string} area
 * @returns {Promise<PriceInterval[]>}
 * @throws {PriceApiError} If today's prices cannot be fetched or are not published.
 */
async function loadToday(todayDate, area) {
  const apiEntries = await fetchDayPrices(todayDate, area);
  if (apiEntries === null) {
    throw new PriceApiError(TODAY_MISSING_MESSAGE);
  }
  return normalizeIntervals(apiEntries);
}

/**
 * Fetches tomorrow's prices for one area. Tomorrow is optional, so a
 * failure is logged and reported as a status instead of thrown.
 * @param {{ year: number, month: number, day: number }} tomorrowDate
 * @param {string} area
 * @returns {Promise<{ status: TomorrowStatus, intervals: PriceInterval[] }>}
 */
async function loadTomorrow(tomorrowDate, area) {
  try {
    const apiEntries = await fetchDayPrices(tomorrowDate, area);
    if (apiEntries === null) {
      return { status: TOMORROW_STATUS.PENDING, intervals: [] };
    }
    return { status: TOMORROW_STATUS.AVAILABLE, intervals: normalizeIntervals(apiEntries) };
  } catch (error) {
    console.error(error);
    return { status: TOMORROW_STATUS.FAILED, intervals: [] };
  }
}

/**
 * Fetches today's prices, and tomorrow's if available, for one area.
 * @param {string} area
 * @param {Date} now
 * @returns {Promise<{ intervals: PriceInterval[], tomorrowStatus: TomorrowStatus }>}
 * @throws {PriceApiError} If today's prices cannot be fetched.
 */
async function loadPrices(area, now) {
  const todayDate = stockholmDate(now);
  const [todayIntervals, tomorrow] = await Promise.all([
    loadToday(todayDate, area),
    loadTomorrow(nextDate(todayDate), area),
  ]);
  return { intervals: mergeDays(todayIntervals, tomorrow.intervals), tomorrowStatus: tomorrow.status };
}

function showPrices({ intervals, tomorrowStatus }, durationMinutes, now) {
  const cheapestWindow = findCheapestWindow(intervals, durationMinutes, now);
  renderCheapestWindow(cheapestWindow, { durationMinutes, tomorrowStatus, now });
  renderPriceChart(toChartBars(aggregateHourly(intervals), cheapestWindow, now));
  renderTomorrowStatus(tomorrowStatus);
}

function toUserMessage(error) {
  return error instanceof PriceApiError ? error.message : GENERIC_ERROR_MESSAGE;
}

/**
 * Hands out request ids and tells whether a given request is still the newest.
 * @returns {() => () => boolean} Starts a request and returns its `isLatest` check.
 */
function createRequestTracker() {
  let latestRequestId = 0;
  return function startRequest() {
    latestRequestId += 1;
    const requestId = latestRequestId;
    return () => requestId === latestRequestId;
  };
}

async function showSelection({ area, durationMinutes }, isLatest) {
  if (!area) {
    renderPrompt();
    return;
  }
  const now = new Date();
  renderLoading();
  const prices = await loadPrices(area, now);
  if (isLatest()) {
    showPrices(prices, durationMinutes, now);
  }
}

function showFailure(error, isLatest) {
  console.error(error);
  if (isLatest()) {
    renderError(toUserMessage(error));
  }
}

/**
 * Creates the handler that runs on every change of the form. Results of
 * older requests are dropped, so a slow response cannot overwrite a newer one.
 * @returns {() => Promise<void>} Never rejects; errors are shown to the user.
 */
function createUpdater() {
  const startRequest = createRequestTracker();
  return async function update() {
    const isLatest = startRequest();
    try {
      await showSelection(readSelection(), isLatest);
    } catch (error) {
      showFailure(error, isLatest);
    }
  };
}

function start() {
  try {
    renderAreaOptions(PRICE_AREAS);
    renderDurationOptions(DURATION_OPTIONS, DEFAULT_DURATION_MINUTES);
    const update = createUpdater();
    onSelectionChange(update);
    update();
  } catch (error) {
    showFailure(error, () => true);
  }
}

start();
