# Hearth

**A winter safety companion for people on chemotherapy and the people who look after them.**

Live: https://lutimize.github.io/hearth/

Winter stacks three risks on top of chemotherapy: flu-season germs arrive while white cells are low, some drugs (oxaliplatin is the best known) make cold air, drinks and objects painful for days after each dose, and icy paths are harder to walk on when treatment has numbed your feet. The public guidance for each of these exists, but it is spread over different pages and none of it knows *which day of your cycle* it is or *what the weather will do*.

Hearth puts them together on one page:

- **Check in.** Type your temperature and tick any of the 14 infection signs CDC lists. At 100.4 °F (38.0 °C) or higher Hearth says "Call your cancer care team now", because CDC calls a fever during chemotherapy a medical emergency, and puts your care team's day and night numbers one tap away. Any other sign means "call right away". Readings in the wrong unit are caught (38.5 typed in °F mode).
- **Your week ahead.** Enter your last treatment date and how often it repeats. Hearth marks the low white-cell days (CDC: often 7 to 12 days after chemotherapy; you can set your team's numbers instead), the cold-sensitive days if your care team told you your treatment causes them (MedlinePlus: five days after each oxaliplatin dose), and lays the 7-day forecast beside them: ice, snow, below freezing, bitter wind chill. It then names the day with the **fewest flags** for errands or a short walk. It never calls a day "safe".
- **History.** A chart of your readings against the fever line, a list with every sign and note, and a CSV download to bring to your next appointment.
- **Fridge card.** One printable page with the fever line, both phone numbers, the CDC sign list and this cycle's dates, so a partner, a child or a neighbour knows what to do at 3 a.m.

Every rule in the app links to its source on the page itself (CDC, NCI, MedlinePlus).

## Privacy

There is no account and no server. Everything stays in your browser's `localStorage`. The only request that leaves the page is the town you search for the forecast (Open-Meteo, no API key, no cookies).

## Not medical advice

Hearth does not diagnose anything and does not know your blood counts. It repeats public guidance, and your care team's instructions always come first. In an emergency, call your local emergency number.

## Run it

It is a static site: plain HTML, CSS and ES modules, no build step.

```
node scripts/serve.mjs         # http://127.0.0.1:8836/
npm test                       # unit tests for every threshold and date rule
# assets/ is committed; to rebuild it from the font and icon packages:
npm install && node scripts/build-assets.mjs
```

`scripts/qa.mjs` clicks through the page in headless Chrome at 1280 px, 375 px and in dark mode (needs `QA_PLAYWRIGHT` and `QA_CHROME`), including a WCAG AA text-contrast check.

## Files

| Path | What |
| --- | --- |
| `src/logic.js` | Fever line, sign list, cycle windows, weather flags, week ranking, CSV. No DOM. |
| `src/sources.js` | Every source, with the short quote each rule rests on |
| `app.js` | The page |
| `test/logic.test.js` | Unit tests |

## Sources

- CDC, Preventing Infections in Cancer Patients: [fever](https://www.cdc.gov/cancer-preventing-infections/patients/fever.html), [overview](https://www.cdc.gov/cancer-preventing-infections/patients/index.html), [signs and symptoms](https://www.cdc.gov/cancer-preventing-infections/patients/symptoms.html), [neutropenia](https://www.cdc.gov/cancer-preventing-infections/patients/neutropenia.html)
- NCI: [Infection and neutropenia](https://www.cancer.gov/about-cancer/treatment/side-effects/infection), [Nerve problems](https://www.cancer.gov/about-cancer/treatment/side-effects/nerve-problems)
- MedlinePlus: [Oxaliplatin injection](https://medlineplus.gov/druginfo/meds/a607035.html)
- Weather: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0)

Fonts: Atkinson Hyperlegible Next and Mono (Braille Institute, SIL OFL 1.1), chosen for readers with low vision. Icons: Phosphor (MIT).

Built for the CodeTheCure Winter Hackathon 2026, track Patient Experience & Support, with help from an AI coding assistant (Claude Code).

## License

MIT
