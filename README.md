# Elprisverktyget

En statisk webbsida som svarar på frågan "När är elen billigast idag?".

Välj elområde (SE1–SE4) och hur länge apparaten ska gå, till exempel 3 timmar för diskmaskinen. Sidan visar dagens spotpriser per timme och markerar den billigaste sammanhängande perioden, till exempel "Idag kl 02:00, snitt 48 öre/kWh". Morgondagens priser kommer med så snart de är publicerade, normalt runt kl 13.

Priserna hämtas direkt i webbläsaren från [elprisetjustnu.se](https://www.elprisetjustnu.se). De är spotpriser exklusive moms, nätavgift och påslag.

## Kör lokalt

Kräver ingen installation. ES-moduler laddas inte från `file://`, så använd en statisk webbserver:

```bash
npx serve .
```

Öppna sedan http://localhost:3000.

## Test

Kräver Node.js 20 eller senare.

```bash
node --test
```

## Struktur

| Fil | Ansvar |
| --- | --- |
| `index.html`, `style.css` | Markup och utseende |
| `src/main.js` | Kopplar ihop formulär, hämtning, beräkning och rendering |
| `src/api.js` | Alla anrop till elprisetjustnu.se |
| `src/prices.js` | Ren logik: billigaste perioden, timsnitt, datum och formatering |
| `src/render.js` | All DOM-uppdatering |
| `test/` | Tester med Nodes inbyggda testkörare |

## Deploy

Varje push till `main` kör testerna och publicerar sidan på GitHub Pages via `.github/workflows/deploy.yml`. Pull requests kör bara testerna. I repots inställningar måste *Settings → Pages → Source* vara satt till *GitHub Actions*.
