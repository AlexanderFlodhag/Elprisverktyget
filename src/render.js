import { formatDay, formatDuration, formatOre, formatTime, TOMORROW_STATUS } from './prices.js';

/** @typedef {import('./prices.js').PriceInterval} PriceInterval */
/** @typedef {import('./prices.js').PriceWindow} PriceWindow */
/** @typedef {import('./prices.js').TomorrowStatus} TomorrowStatus */

const AREA_NAMES = {
  SE1: 'Luleå',
  SE2: 'Sundsvall',
  SE3: 'Stockholm',
  SE4: 'Malmö',
};

function byId(id) {
  return document.getElementById(id);
}

function createElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function createOption(value, label) {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  return option;
}

/**
 * Fills the price area dropdown.
 * @param {string[]} areas
 */
export function renderAreaOptions(areas) {
  const select = byId('area');
  areas.forEach((area) => select.append(createOption(area, `${area} – ${AREA_NAMES[area] ?? area}`)));
}

/**
 * Fills the run time dropdown and selects the default.
 * @param {number[]} durations In minutes.
 * @param {number} defaultMinutes
 */
export function renderDurationOptions(durations, defaultMinutes) {
  const select = byId('duration');
  durations.forEach((minutes) => select.append(createOption(String(minutes), formatDuration(minutes))));
  select.value = String(defaultMinutes);
}

/**
 * Reads the user's current choices from the form.
 * @returns {{ area: string, durationMinutes: number }} Area is "" when none is chosen.
 */
export function readSelection() {
  return {
    area: byId('area').value,
    durationMinutes: Number(byId('duration').value),
  };
}

/**
 * Calls the handler whenever the user changes a choice.
 * @param {() => void} handler
 */
export function onSelectionChange(handler) {
  byId('selection').addEventListener('change', handler);
}

function showResult(...children) {
  const result = byId('result');
  result.classList.remove('is-error');
  result.replaceChildren(...children);
}

function hideChart() {
  byId('chart-section').hidden = true;
}

/** Asks the user to pick a price area. */
export function renderPrompt() {
  showResult(createElement('p', 'result-detail', 'Välj ditt elområde för att se när elen är billigast.'));
  hideChart();
}

/** Shows that prices are being fetched. */
export function renderLoading() {
  showResult(createElement('p', 'result-detail', 'Hämtar elpriser…'));
}

/**
 * Shows an error message in place of the result.
 * @param {string} message In Swedish.
 */
export function renderError(message) {
  const result = byId('result');
  result.classList.add('is-error');
  result.replaceChildren(createElement('p', 'result-detail', message));
  hideChart();
}

/**
 * Shows the cheapest start time, or why there is none.
 * @param {PriceWindow | null} cheapestWindow
 * @param {{ durationMinutes: number, tomorrowStatus: TomorrowStatus, now: Date }} context
 */
export function renderCheapestWindow(cheapestWindow, { durationMinutes, tomorrowStatus, now }) {
  if (cheapestWindow === null) {
    showResult(createElement('p', 'result-detail', noWindowMessage(durationMinutes, tomorrowStatus)));
    return;
  }
  const { start, end, averageOre } = cheapestWindow;
  showResult(
    createElement('p', 'result-label', `Billigast att starta (${formatDuration(durationMinutes)})`),
    createElement('p', 'result-time', `${capitalize(formatDay(start, now))} kl ${formatTime(start)}`),
    createElement(
      'p',
      'result-detail',
      `Snitt ${formatOre(averageOre)} öre/kWh · klar ${formatDay(end, now)} kl ${formatTime(end)}`,
    ),
  );
}

const NO_WINDOW_HINTS = {
  [TOMORROW_STATUS.AVAILABLE]: 'Välj en kortare tid.',
  [TOMORROW_STATUS.PENDING]: 'Välj en kortare tid, eller vänta tills morgondagens priser publiceras runt kl 13.',
  [TOMORROW_STATUS.FAILED]: 'Välj en kortare tid, eller ladda om sidan för att försöka hämta morgondagens priser igen.',
};

const TOMORROW_STATUS_MESSAGES = {
  [TOMORROW_STATUS.AVAILABLE]: 'Morgondagens priser är med i diagrammet.',
  [TOMORROW_STATUS.PENDING]: 'Morgondagens priser publiceras normalt runt kl 13.',
  [TOMORROW_STATUS.FAILED]: 'Morgondagens priser kunde inte hämtas just nu. Ladda om sidan för att försöka igen.',
};

function noWindowMessage(durationMinutes, tomorrowStatus) {
  const base = `Det finns inte tillräckligt med kommande priser för att köra i ${formatDuration(durationMinutes)}.`;
  return `${base} ${NO_WINDOW_HINTS[tomorrowStatus]}`;
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Draws the price chart from bars described by toChartBars.
 * @param {ReturnType<typeof import('./prices.js').toChartBars>} bars
 */
export function renderPriceChart(bars) {
  byId('chart').replaceChildren(...bars.map(createBar));
  byId('chart-section').hidden = false;
}

function createBar(bar) {
  const column = createBarColumn(bar);
  column.append(createBarFill(bar.heightRatio), createElement('span', 'bar-label', bar.hourLabel));
  return column;
}

function createBarColumn({ interval, isPast, isCheapest, isNewDay }) {
  const label = describeInterval(interval);
  const column = createElement('div', 'bar-column');
  column.classList.toggle('is-past', isPast);
  column.classList.toggle('is-cheapest', isCheapest);
  column.classList.toggle('is-new-day', isNewDay);
  column.title = label;
  column.setAttribute('role', 'listitem');
  column.setAttribute('aria-label', label);
  return column;
}

function describeInterval({ start, end, orePerKwh }) {
  return `kl ${formatTime(start)}–${formatTime(end)}: ${formatOre(orePerKwh)} öre/kWh`;
}

function createBarFill(heightRatio) {
  const fill = createElement('div', 'bar');
  fill.style.setProperty('--ratio', String(heightRatio));
  return fill;
}

/**
 * Tells the user whether tomorrow's prices are included, pending or failed.
 * @param {TomorrowStatus} status
 */
export function renderTomorrowStatus(status) {
  byId('tomorrow-status').textContent = TOMORROW_STATUS_MESSAGES[status];
}
