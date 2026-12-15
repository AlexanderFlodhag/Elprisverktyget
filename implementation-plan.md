# Implementationsplan: Elprisverktyget – "När är elen billigast idag?"

## Kontext
Målet är en statisk sida (GitHub Pages) där användaren väljer elområde (SE1–SE4) och hur länge en apparat ska gå, och får se dagens spotpriser samt det billigaste sammanhängande tidsfönstret ("Starta kl 02:00, snitt 48 öre/kWh"). Morgondagens priser visas när de publicerats (~13:00). Budget ~5 h, så fokus ligger på en välfungerande kärnfunktion. All kod följer konventionerna i `CLAUDE.md` (ES-moduler, inga beroenden, inget byggsteg).

Arbetet görs på feature-branchen `feature/cheapest-window`, aldrig direkt på `main`.

## Filer

| Fil | Innehåll |
|---|---|
| `index.html` | Formulär (elområde och körtid som `<select>`), resultatruta, prisdiagram, statusrad, flikikon som inbäddad SVG |
| `style.css` | Enkel responsiv layout med ljust/mörkt tema, stapeldiagram med CSS, markering av billigaste fönster |
| `src/prices.js` | Ren logik (inga fetch-anrop, ingen DOM, läser aldrig aktuell tid) |
| `src/api.js` | Fetch mot elprisetjustnu.se |
| `src/render.js` | All DOM-uppdatering |
| `src/main.js` | Kopplar ihop: läs input → hämta → beräkna → rendera |
| `test/prices.test.js` | Tester för `prices.js` |
| `test/api.test.js` | Tester för `api.js` med en fejkad `fetch` |
| `package.json` | Endast `"type": "module"` och testskript, inga beroenden. Behövs för att Node ska tolka `.js` som ES-moduler i testerna. |
| `.github/workflows/deploy.yml` | Kör tester, deployar till Pages vid push till `main` |
| `.gitignore` | Utesluter `.vs/` och `node_modules/` |
| `README.md` | Kort beskrivning, körning, test, deploy |

## Design per modul

### `src/prices.js` (ren logik)
- `PRICE_AREAS` och `DURATION_OPTIONS` – elområden och valbara körtider (15 min, 30 min, 1–8 h).
- `stockholmDate(instant)` → `{ year, month, day }` i Europe/Stockholm (via `Intl.DateTimeFormat` med `timeZone`).
- `nextDate({ year, month, day })` → nästa kalenderdag. Räknas på kalenderdatum, inte +24 h, så sommartid inte ställer till det.
- `normalizeIntervals(raw)` → `[{ start: Date, end: Date, orePerKwh }]`, sorterat på start. `orePerKwh = SEK_per_kWh * 100`. Ogiltig data ger `TypeError`.
- `mergeDays(today, tomorrow)` → en sammanhängande lista (`tomorrow` kan vara `null`).
- `findCheapestWindow(intervals, durationMinutes, now)` → `{ start, end, averageOre } | null`
  - Kandidatstarter är intervall vars `start >= now`, så fönstret kan inte starta i det förflutna.
  - Fönstret byggs från `time_start`/`time_end`, aldrig från ett antaget antal intervall, och spänner aldrig över luckor i datan.
  - Snittet är tidsviktat (minuter × pris). Sista intervallet viktas delvis om längden inte går jämnt upp.
  - Vid lika pris väljs den tidigaste starten.
  - Returnerar `null` om inget fönster ryms i tillgänglig data.
- `aggregateHourly(intervals)` → tidsviktat snitt per klocktimme, för diagrammet.
- `overlaps(a, b)`, `isSameStockholmDay(a, b)` – hjälpfunktioner för diagrammet.
- Formatering: `formatOre` (`"48"`), `formatTime` (`"02:00"`), `formatDay` (`"idag"`, `"imorgon"` eller datum), `formatDuration` (`"3 timmar"`).

### `src/api.js`
- `buildPriceUrl({ year, month, day }, area)` → URL enligt mönstret i `CLAUDE.md` (nollutfyllt MM-DD). Okänt elområde ger `RangeError`.
- `fetchDayPrices(date, area, fetchFn)`:
  - 200: returnerar JSON-listan
  - 404: returnerar `null` (normalt för morgondagen, "inte publicerat än")
  - nätverksfel, annan status eller ogiltig JSON: kastar `PriceApiError` med svenskt meddelande.

### `src/render.js`
- `renderAreaOptions`, `renderDurationOptions` – fyller dropdown-menyerna.
- `readSelection`, `onSelectionChange` – läser formuläret och lyssnar på ändringar.
- `renderPrompt`, `renderLoading`, `renderError(message)`.
- `renderCheapestWindow(cheapest, context)` → "Idag kl 02:00 – snitt 48 öre/kWh · klar idag kl 05:00", eller en förklaring om inget fönster ryms.
- `renderPriceChart(hours, cheapest, now)` → en CSS-stapel per timme med öre/kWh i tooltip och aria-label. Markerar fönstret, passerad tid och dagsskiftet.
- `renderTomorrowStatus(available)` → "Morgondagens priser publiceras normalt runt kl 13."

### `src/main.js`
- Uppdaterar vid sidladdning och vid `change` i formuläret.
- `now = new Date()` läses **här** och skickas vidare.
- Hämtar idag och imorgon parallellt (`Promise.all`). Saknas dagens priser är det ett fel, saknas morgondagens visas "ej publicerat".
- Hela flödet ligger i `try/catch` → `renderError` med svenskt meddelande, aldrig en tom sida.
- Bara det senaste anropet renderas, så ett långsamt svar inte skriver över ett nyare val.
- Inget globalt tillstånd.

## Tester
Skrivs tillsammans med koden och körs med `node --test` (Node 20+).
- Normal dag med 96 kvartsintervall → rätt billigaste fönster och snitt.
- Sommartidsdag med 92 intervall och vintertidsdag med 100 intervall.
- Fönster längre än tillgänglig data → `null`.
- Tom data → `null`.
- `now` mitt på dagen → fönstret startar inte i det förflutna.
- Fönster över midnatt när morgondagen finns.
- Lucka mellan intervall → fönstret spänner inte över luckan.
- Tidsviktat snitt med blandade intervallängder, delvis använt sista intervall, negativa priser.
- `stockholmDate`/`nextDate` runt nyår, skottdag och sommartidsbyten.
- `buildPriceUrl` nollutfyllnad och `fetchDayPrices` för 200, 404, felstatus, nätverksfel och ogiltig JSON.

## Deploy (`.github/workflows/deploy.yml`)
- Trigger: push till `main`, pull requests och `workflow_dispatch`.
- Jobb `test`: `actions/setup-node` (Node 24) → `node --test`.
- Jobb `deploy` (kräver att `test` gått igenom, bara på `main`): `configure-pages` → `upload-pages-artifact` (rotkatalogen) → `deploy-pages`.
- I repots inställningar måste *Settings → Pages → Source* vara satt till *GitHub Actions*. Mallarna för Jekyll och Static HTML som GitHub föreslår ska inte användas.

## Ordning
1. Branch + `package.json` + `prices.js` med tester
2. `api.js` + `main.js` + `render.js`, få flödet att fungera hela vägen
3. Prisdiagram + styling
4. Workflow + README

## Utanför scope (förslag som GitHub issues senare)
Notiser, historik, jämförelse av elbolag, PWA, att spara valt elområde mellan besök.

## Verifiering
- `node --test` – alla tester gröna.
- `npx serve .` → http://localhost:3000, testa alla fyra elområden och olika körtider i webbläsaren.
- Kontrollera före och efter kl 13 att morgondagen visas respektive "ej publicerat".
- Simulera nätverksfel (DevTools offline) → svenskt felmeddelande visas.
- Efter merge: kontrollera att Actions-körningen deployar och att Pages-sidan laddar.
