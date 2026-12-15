import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buildPriceUrl, fetchDayPrices, PriceApiError } from '../src/api.js';

const DATE = { year: 2026, month: 3, day: 5 };

function fakeResponse(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: () => (body instanceof Error ? Promise.reject(body) : Promise.resolve(body)),
  };
}

describe('buildPriceUrl', () => {
  test('pads month and day with zeros', () => {
    assert.equal(
      buildPriceUrl(DATE, 'SE3'),
      'https://www.elprisetjustnu.se/api/v1/prices/2026/03-05_SE3.json',
    );
  });

  test('throws on an unknown price area', () => {
    assert.throws(() => buildPriceUrl(DATE, 'SE5'), RangeError);
  });
});

describe('fetchDayPrices', () => {
  test('returns the parsed price list', async () => {
    const data = [{ time_start: 'a', time_end: 'b', SEK_per_kWh: 1 }];
    const result = await fetchDayPrices(DATE, 'SE1', async () => fakeResponse(200, data));
    assert.deepEqual(result, data);
  });

  test('requests the URL for the given day and area', async () => {
    const requested = [];
    await fetchDayPrices(DATE, 'SE4', async (url) => {
      requested.push(url);
      return fakeResponse(200, []);
    });
    assert.deepEqual(requested, ['https://www.elprisetjustnu.se/api/v1/prices/2026/03-05_SE4.json']);
  });

  test('returns null when the day is not published (404)', async () => {
    assert.equal(await fetchDayPrices(DATE, 'SE2', async () => fakeResponse(404)), null);
  });

  test('throws PriceApiError on other error statuses', async () => {
    await assert.rejects(fetchDayPrices(DATE, 'SE2', async () => fakeResponse(500)), PriceApiError);
  });

  test('throws PriceApiError on network errors', async () => {
    const failingFetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await assert.rejects(fetchDayPrices(DATE, 'SE2', failingFetch), PriceApiError);
  });

  test('throws PriceApiError on invalid JSON', async () => {
    const badJson = async () => fakeResponse(200, new SyntaxError('Unexpected token'));
    await assert.rejects(fetchDayPrices(DATE, 'SE2', badJson), PriceApiError);
  });

  test('passes an abort signal to fetch', async () => {
    const signals = [];
    await fetchDayPrices(DATE, 'SE2', async (url, options) => {
      signals.push(options?.signal);
      return fakeResponse(200, []);
    });
    assert.ok(signals[0] instanceof AbortSignal);
  });

  test('throws PriceApiError with a timeout message when the server does not answer', async () => {
    const hangingFetch = (url, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    });
    await assert.rejects(
      fetchDayPrices(DATE, 'SE2', hangingFetch, 10),
      (error) => error instanceof PriceApiError && /i tid/.test(error.message),
    );
  });
});
