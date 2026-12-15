import {
  formatDay,
  formatDuration,
  formatOre,
  formatTime,
  isSameStockholmDay,
  overlaps,
  TOMORROW_STATUS,
} from './prices.js';

const AREA_NAMES = {
  SE1: 'Luleå',
  SE2: 'Sundsvall',
  SE3: 'Stockholm',
  SE4: 'Malmö',
};

const HOUR_LABEL_EVERY = 3;
const MIN_BAR_RATIO = 0.02;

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
 * @param {{ start: Date, end: Date, averageOre: number } | null} cheapest
 * @param {{ durationMinutes: number, tomorrowStatus: string, now: Date }} context
 */
export function renderCheapestWindow(cheapest, { durationMinutes, tomorrowStatus, now }) {
  if (cheapest === null) {
    showResult(createElement('p', 'result-detail', noWindowMessage(durationMinutes, tomorrowStatus)));
    return;
  }
  showResult(
    createElement('p', 'result-label', `Billigast att starta (${formatDuration(durationMinutes)})`),
    createElement('p', 'result-time', `${capitalize(formatDay(cheapest.start, now))} kl ${formatTime(cheapest.start)}`),
    createElement(
      'p',
      'result-detail',
      `Snitt ${formatOre(cheapest.averageOre)} öre/kWh · klar ${formatDay(cheapest.end, now)} kl ${formatTime(cheapest.end)}`,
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
 * Draws one bar per hour, marking past hours and the cheapest window.
 * @param {Array<{ start: Date, end: Date, orePerKwh: number }>} hours
 * @param {{ start: Date, end: Date } | null} cheapest
 * @param {Date} now
 */
export function renderPriceChart(hours, cheapest, now) {
  const maxOre = Math.max(0, ...hours.map((hour) => hour.orePerKwh));
  const bars = hours.map((hour, index) => createBar(hour, {
    maxOre,
    isPast: hour.end <= now,
    isCheapest: cheapest !== null && overlaps(hour, cheapest),
    isNewDay: index > 0 && !isSameStockholmDay(hour.start, hours[index - 1].start),
    showLabel: index % HOUR_LABEL_EVERY === 0,
  }));
  byId('chart').replaceChildren(...bars);
  byId('chart-section').hidden = false;
}

function createBar(hour, { maxOre, isPast, isCheapest, isNewDay, showLabel }) {
  const label = `kl ${formatTime(hour.start)}–${formatTime(hour.end)}: ${formatOre(hour.orePerKwh)} öre/kWh`;
  const column = createElement('div', 'bar-column');
  column.classList.toggle('is-past', isPast);
  column.classList.toggle('is-cheapest', isCheapest);
  column.classList.toggle('is-new-day', isNewDay);
  column.title = label;
  column.setAttribute('role', 'listitem');
  column.setAttribute('aria-label', label);

  const bar = createElement('div', 'bar');
  bar.style.setProperty('--ratio', String(barRatio(hour.orePerKwh, maxOre)));
  const hourLabel = createElement('span', 'bar-label', showLabel ? formatTime(hour.start).slice(0, 2) : '');
  column.append(bar, hourLabel);
  return column;
}

function barRatio(orePerKwh, maxOre) {
  if (maxOre <= 0) {
    return MIN_BAR_RATIO;
  }
  return Math.max(MIN_BAR_RATIO, orePerKwh / maxOre);
}

/**
 * Tells the user whether tomorrow's prices are included, pending or failed.
 * @param {string} status One of TOMORROW_STATUS.
 */
export function renderTomorrowStatus(status) {
  byId('tomorrow-status').textContent = TOMORROW_STATUS_MESSAGES[status];
}
