# CPAP-logg

Personlig nettapp for å se og tolke CPAP-data (ResMed AirSense 11) fra SD-kortet. Kjører på Netlify (prosjekt `cpaplogg`, cpaplogg.netlify.app) og som en side i Claude («CPAP-logg - Netlify»). Begge bruker filene i `public/` og samme lager. All tekst i appen er på norsk bokmål.

## Oppbygning

- `public/` – frontend i ren HTML, CSS og JavaScript (ingen rammeverk, ingen byggesteg).
  - `edf.js` leser EDF-filene fra SD-kortet i nettleseren, `upload.js` laster opp, `score.js` beregner nattscore, `natt.js` viser én natt, `info.js` har (i)-forklaringene, `tid.js` håndterer tidssoner, `notat.js` notater per natt, `kopi.js` sikkerhetskopi (zip og CSV), `rapport.js` legerapporten.
  - `claude.js` gjør ingenting på nettsiden. I Claude sender den kallene til `/api/` gjennom tilkoblingen «CPAP-logg». Uten tilkobling holdes nettene bare i minnet.
- `api/` – handlere i stilen `(req, res)`. Alle unntatt `login`, `logout` og `session` krever innlogging via `requireLogin`.
  - `tolk.js` sender data til AI-modeller via Vercel AI Gateway.
- `netlify/functions/` – `api.js` svarer på `/api/*`. `mcp.js` er tilkoblingen til Claude (`/mcp`, `/oauth/register`, `/oauth/token`, `/.well-known/oauth-*`) og kaller de samme handlerne. `koble.js` er passordsiden for Claude, med grense på antall forsøk.
- `lib/` – felles kode: `auth.js` (passord og signert sesjonscookie), `oauth.js` (innlogging for Claude), `reqres.js`, `blob.js` (lageret), `store.js` (nattoppsummeringer), `rawstore.js` (rådata delt opp i biter).

## Lagring

Alt lagres i **Netlify Blobs** (butikken `cpap-logg`) under prefikset `cpap/`. Det finnes ingen database. Brukte engangskoder fra innloggingen i Claude ligger under `oauth/`.

- `cpap/netter.json` (tall per natt), `cpap/raa/<dato>/` (rådata), `cpap/notater.json` og `cpap/oppsett.json`. `cpap/v3.json` brukes ikke lenger, men **skal ikke slettes**: eldre utgaver av koden sletter alle data hvis den mangler, også ved tilbakerulling i Netlify.
- Appen sletter aldri netter av seg selv. Ikke legg inn slik sletting uten at brukeren uttrykkelig ber om det.
- `netter.json` og `notater.json` skal bare endres med `updateStore`/`updateJson`, ellers kan samtidig lagring overskrive netter.
- Nye tall i sammendraget: øk `SV` i `edf.js` og legg feltet i `FIELDS` i `lib/store.js`. Eldre netter regnes ut på nytt når SD-kortet lastes opp igjen.

## Miljøvariabler (ligger i Netlify, aldri i koden)

`APP_PASSWORD`, `SESSION_SECRET` (valgfri), `AI_GATEWAY_API_KEY` (trengs for tolkning), `AI_MODEL` (valgfri). Nytt `APP_PASSWORD` logger ut Claude.

## Arbeidsflyt

1. Gjør endringer på en egen gren.
2. Publiser innholdet i `public/` til Claude-siden, så brukeren kan teste der.
3. Åpne en pull request. Brukeren slår selv sammen med `main`.
4. Brukeren publiserer selv i Netlify når flere endringer er samlet. Hver produksjonspublisering koster 15 credits, så ikke publiser direkte til Netlify.

- Claude-siden og forhåndsvisninger i Netlify bruker **samme lager som produksjon**. Vær forsiktig med kode som sletter eller skriver om data.
- Endringer i `api/`, `lib/` og `netlify/` virker ikke i Claude før de er publisert i Netlify. Prøv dem i forhåndsvisningen.
- Stier i `public/index.html` må være relative (`app.js`, ikke `/app.js`), ellers virker ikke siden i Claude.
- Det finnes ingen tester eller byggesteg.
- Hold koden enkel og uten rammeverk. Ikke legg til avhengigheter uten grunn.
