import { PRICE_AREAS } from './prices.js';

const BASE_URL = 'https://www.elprisetjustnu.se/api/v1/prices';
const HTTP_NOT_FOUND = 404;
const REQUEST_TIMEOUT_MS = 10_000;

const CONNECTION_MESSAGE = 'Kunde inte hämta elpriserna. Kontrollera din internetanslutning och försök igen.';
const TIMEOUT_MESSAGE = 'Prisservern svarade inte i tid. Försök igen om en stund.';
const INVALID_DATA_MESSAGE = 'Prisdatan från servern kunde inte läsas. Försök igen om en stund.';

/** An error whose message can be shown to the user as it is. */
export class PriceApiError extends Error {
  /**
   * @param {string} message User-facing message in Swedish.
   * @param {{ cause?: unknown }} [options]
   */
  constructor(message, options) {
    super(message, options);
    this.name = 'PriceApiError';
  }
}

/**
 * Builds the API URL for one day's prices in one price area.
 * @param {{ year: number, month: number, day: number }} date
 * @param {string} area One of PRICE_AREAS.
 * @returns {string}
 * @throws {RangeError} If the area is unknown.
 */
export function buildPriceUrl({ year, month, day }, area) {
  if (!PRICE_AREAS.includes(area)) {
    throw new RangeError(`Unknown price area: ${area}`);
  }
  return `${BASE_URL}/${year}/${pad(month)}-${pad(day)}_${area}.json`;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function isTimeout(error) {
  return error?.name === 'TimeoutError';
}

function toPriceApiError(error, message) {
  return new PriceApiError(isTimeout(error) ? TIMEOUT_MESSAGE : message, { cause: error });
}

/**
 * Fetches one day's raw price list.
 * @param {{ year: number, month: number, day: number }} date
 * @param {string} area One of PRICE_AREAS.
 * @param {typeof fetch} [fetchFn] Injected in tests.
 * @param {number} [timeoutMs] Gives up on the request after this long.
 * @returns {Promise<Array<object> | null>} Null if the day is not published yet.
 * @throws {PriceApiError} On network errors, timeouts, unexpected status codes or invalid JSON.
 */
export async function fetchDayPrices(date, area, fetchFn = globalThis.fetch, timeoutMs = REQUEST_TIMEOUT_MS) {
  const url = buildPriceUrl(date, area);
  const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) }).catch((error) => {
    throw toPriceApiError(error, CONNECTION_MESSAGE);
  });
  if (response.status === HTTP_NOT_FOUND) {
    return null;
  }
  if (!response.ok) {
    throw new PriceApiError(`Prisservern svarade med ett fel (${response.status}). Försök igen om en stund.`);
  }
  return response.json().catch((error) => {
    throw toPriceApiError(error, INVALID_DATA_MESSAGE);
  });
}
