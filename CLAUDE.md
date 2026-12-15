# CLAUDE.md

## Project

Static web page that answers "When is electricity cheapest today?" The user picks a Swedish price area (SE1–SE4) and how long an appliance will run (e.g. 3 hours for a dishwasher). The page shows today's spot prices and highlights the cheapest continuous time window ("Start at 02:00, avg 48 öre/kWh"). Tomorrow's prices are shown once published (usually around 13:00).

Built for households on hourly/quarter-hourly electricity contracts who want to move laundry, dishwashing and EV charging to cheap hours without calculating it by hand.

Scope: ~5 hours of work in total. Keep it small. One working core feature beats several half-finished ones.

## Tech stack

* Plain HTML, CSS and JavaScript (ES modules). No framework, no build step.
* Price data from the elprisetjustnu.se API (free, no API key, callable from the browser).
* Node's built-in test runner (`node --test`). No test dependencies.
* GitHub Pages, deployed via GitHub Actions on push to `main`. Only `index.html`, `style.css` and `src/` are published: the deploy job copies them into a temporary `_site/` folder. A new file or folder the browser needs must be added to that copy step.
* Actions in the workflow are pinned to full commit SHAs (with the version as a comment). Dependabot keeps them up to date.

### Data source

```
https://www.elprisetjustnu.se/api/v1/prices/{YYYY}/{MM}-{DD}_{SE1|SE2|SE3|SE4}.json
```

* Returns a list of price intervals with `time_start`, `time_end` and price fields (e.g. `SEK_per_kWh`).
* **Never assume 24 values per day.** Prices are set per 15 minutes (usually 96 intervals), and DST days have 92 or 100. Always calculate from `time_start`/`time_end`.
* All dates and times are Swedish time (Europe/Stockholm).
* A 404 for tomorrow's file means prices are not published yet. This is a normal state, not an error.

## Code conventions

* `const` by default, `let` only when reassignment is needed, never `var`.
* Named exports only (`export function ...`), no default exports.
* JSDoc on all exported functions.
* Naming: `camelCase` for functions and variables, `PascalCase` for classes, `UPPER_SNAKE_CASE` for true constants.
* Code, variable names and commit messages in English. All user-facing text in Swedish.
* Prices are displayed in öre/kWh, rounded to whole numbers.

## Architecture

* All network I/O lives in `src/api.js`. All DOM manipulation lives in `src/render.js`. Logic in `src/prices.js` must never call `fetch`, touch the DOM or read the current time. Time is passed in as an argument.
* Functions do one thing. If a function needs a comment to explain what it does, split it.
* No global variables or global state. Pass data as arguments. `src/main.js` is the only place that wires things together.
* All external calls must have explicit error handling. Never swallow exceptions. The user gets a clear message in Swedish, never a blank page.
* Tests are written alongside implementation, not after. Cover edge cases: 92/100-interval days, a window longer than the available data, and empty data.

## Rules

* Do not add dependencies (npm packages, CDN libraries, frameworks) without asking.
* Do not introduce a build step (bundler, TypeScript, transpiling) without asking.
* Do not add a backend, database or login. This is a static site.
* Do not change the data source without asking.
* Do not add features outside scope (notifications, history, provider comparisons, PWA) without asking. Suggest them as GitHub issues instead.
* Do not change the deploy workflow without asking.
* Never delete or weaken tests to make them pass. Fix the code.
* Never hardcode dates, price areas or number of intervals.
* Never commit directly to main. Work in feature branches.

## Project structure

```
/
├── CLAUDE.md
├── index.html          # Markup
├── style.css           # All styling
├── src/
│   ├── main.js         # Entry point: reads input, calls api, runs logic, renders
│   ├── api.js          # All fetch calls to elprisetjustnu.se
│   ├── prices.js       # Pure logic: cheapest window, averages, formatting
│   └── render.js       # All DOM updates
├── test/
│   └── prices.test.js
├── .github/
│   ├── dependabot.yml  # Weekly updates of the pinned actions
│   └── workflows/
│       └── deploy.yml  # Run tests, deploy index.html, style.css and src/ to GitHub Pages
└── README.md
```

## Setup

No installation needed. Requires Node.js 20+ for running tests.

## Run

```bash
npx serve .
# Open http://localhost:3000
```

Any static file server works. ES modules do not load from `file://`.

## Test

```bash
node --test
```
