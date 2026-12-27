'use strict';
/* global JSZip, CPAPEDF, S, $, api, dagÅr, n, fetchFile, setMsg */
// Sikkerhetskopi: alle nettene som en zip med samme mapper som på SD-kortet, pluss tall, notater og oppsett.
// Zip-fila kan lastes opp igjen under «Last opp», og mappen DATALOG kan også leses av andre programmer.
const NETTER_PER_FIL = 60; // pustekurvene er store, så lange perioder deles i flere filer
const kdlg = $('kopiDlg');

// Lagrer en fil hos brukeren. claude.js bytter den ut i Claude.
window.lagreFil = window.lagreFil || (async (navn, data) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data]));
  a.download = navn; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
});

const CSV_FELT = [['dato', 'Dato'], ['ahi', 'AHI'], ['ahiMaskin', 'AHI (maskinens tall)'], ['timer', 'Timer med maske'], ['okter', 'Økter'], ['perioder', 'Perioder'], ['avbrudd', 'Avbrudd'], ['pauseMin', 'Avbrudd (min)'],
  ['obstruktive', 'Obstruktive'], ['sentrale', 'Sentrale'], ['hypopneer', 'Hypopnéer'], ['uklassifisert', 'Uklassifiserte'], ['rera', 'RERA'], ['csrMin', 'Cheyne-Stokes (min)'],
  ['trykkInnstMin', 'Innstilt trykk min'], ['trykkInnstMaks', 'Innstilt trykk maks'], ['trykkSnitt', 'Trykk snitt'], ['trykk90', 'Trykk 90 %'], ['trykk95', 'Trykk 95 %'], ['trykkMaks', 'Trykk maks'],
  ['lekkasjeSnitt', 'Lekkasje snitt (L/min)'], ['lekkasje90', 'Lekkasje 90 %'], ['lekkasje95', 'Lekkasje 95 %'], ['lekkasjeMaks', 'Lekkasje maks'], ['lekkasjeStor', 'Stor lekkasje (% av tiden)'],
  ['pustefrekvens', 'Pustefrekvens'], ['tidevolum', 'Tidevolum (mL)'], ['minuttventilasjon', 'Minuttventilasjon (L/min)'], ['flowbegrensning', 'Flowbegrensning'], ['snorking', 'Snorking'],
  ['spo2Snitt', 'SpO2 snitt'], ['spo2Min', 'SpO2 min'], ['pulsSnitt', 'Puls snitt']];

// Semikolon og desimalkomma, slik norsk Excel forventer. Tekst som ligner en formel, får en apostrof foran.
function lagCsv(rows) {
  const tekst = (t) => '"' + String(t).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""') + '"';
  const linjer = [[...CSV_FELT.map((f) => tekst(f[1])), tekst('Notat')].join(';')];
  for (const r of rows) {
    linjer.push([...CSV_FELT.map(([k]) => (r[k] == null ? '' : String(r[k]).replace('.', ','))), S.notater[r.dato] ? tekst(S.notater[r.dato].tekst) : ''].join(';'));
  }
  return '\ufeff' + linjer.join('\r\n') + '\r\n';
}

async function nattFiler(r, medKurve) {
  if (r.bunter) {
    const filer = await CPAPEDF.unpack(await fetchFile(r.dato, { navn: 'natt-liten.bin', deler: r.bunter.liten }));
    if (medKurve && r.bunter.kurve) filer.push(...await CPAPEDF.unpack(await fetchFile(r.dato, { navn: 'natt-kurve.bin', deler: r.bunter.kurve })));
    return filer;
  }
  const idx = await api('/api/natt?dato=' + r.dato); // det eldste formatet: én fil om gangen
  const ut = [];
  for (const f of idx.filer) if (medKurve || !/_BRP\.edf$/i.test(f.navn)) ut.push({ name: f.navn, buf: await fetchFile(r.dato, f) });
  return ut;
}

const kopiMsg = (t, kind = '') => { $('kopiMsg').className = 'msg' + (kind ? ' ' + kind : ''); $('kopiMsg').textContent = t; };
const iDag = () => new Date().toLocaleDateString('sv-SE'); // ÅÅÅÅ-MM-DD i lokal tid
const LES_MEG = 'Sikkerhetskopi fra CPAP-logg.\r\n\r\nDATALOG inneholder originalfilene fra SD-kortet, med én mappe per natt.\r\ncpap-logg/netter.csv kan åpnes i Excel. netter.json, notater.json og oppsett.json er appens egne data.\r\n\r\nLegg dataene tilbake med «Last opp» og «Velg zip-fil» i appen. Netter og notater som allerede finnes, endres ikke.\r\nFila inneholder helseopplysninger. Oppbevar den trygt.\r\n';

let kopierer = false;
async function lagKopi() {
  if (kopierer || !S.nights.length) return;
  kopierer = true;
  $('kopiLag').disabled = $('kopiCsv').disabled = true;
  const medKurve = $('kopiKurve').checked;
  const p = $('kopiProgress'); p.hidden = false; p.firstElementChild.style.width = '0';
  const mangler = [];
  try {
    await lastNotater();
    if (S.notatFeil && !document.documentElement.classList.contains('i-claude')) throw new Error('Kunne ikke hente notatene, så kopien ville blitt ufullstendig. Prøv igjen.');
    const oppsett = await api('/api/oppsett');
    const netter = S.nights.slice(), per = medKurve ? NETTER_PER_FIL : netter.length;
    const deler = Math.ceil(netter.length / per);
    let ferdig = 0;
    for (let d = 0; d < deler; d++) {
      const zip = new JSZip();
      for (const r of netter.slice(d * per, (d + 1) * per)) {
        kopiMsg(`Henter natt ${++ferdig} av ${netter.length} …`);
        try {
          for (const f of await nattFiler(r, medKurve)) zip.file(`DATALOG/${r.dato.replace(/-/g, '')}/${f.name}`, f.buf);
        } catch (e) { if (e.auth) throw e; mangler.push(r.dato); }
        p.firstElementChild.style.width = Math.round((ferdig / netter.length) * 100) + '%';
      }
      zip.file('cpap-logg/netter.json', JSON.stringify(netter, null, 1));
      zip.file('cpap-logg/notater.json', JSON.stringify(S.notater, null, 1));
      zip.file('cpap-logg/oppsett.json', JSON.stringify(oppsett, null, 1));
      zip.file('cpap-logg/netter.csv', lagCsv(netter));
      zip.file('LES-MEG.txt', LES_MEG);
      kopiMsg('Lager zip-fila …');
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
      await window.lagreFil(`cpap-logg-kopi-${iDag()}${deler > 1 ? `-del${d + 1}av${deler}` : ''}.zip`, blob);
      kopiMsg(`Kopien er laget: ${netter.length - mangler.length} netter, ${n(blob.size / 1048576, 1)} MB${deler > 1 ? ` i siste av ${deler} filer` : ''}.`, 'ok');
    }
    const feil = [];
    if (mangler.length) feil.push(`Rådata for ${mangler.length} ${mangler.length === 1 ? 'natt' : 'netter'} kunne ikke hentes og er ikke med: ${mangler.map(dagÅr).join(', ')}.`);
    if (S.notatFeil) feil.push('Notatene kunne ikke hentes og er ikke med.');
    if (feil.length) kopiMsg('Kopien er laget, men er ikke fullstendig. ' + feil.join(' '), 'err');
  } catch (e) { if (!e.auth) kopiMsg(e.message || 'Kunne ikke lage kopien.', 'err'); }
  finally { kopierer = false; p.hidden = true; $('kopiLag').disabled = $('kopiCsv').disabled = false; }
}

$('kopiBtn').addEventListener('click', () => { if (!kopierer) kopiMsg(''); if (kdlg.showModal) kdlg.showModal(); else kdlg.setAttribute('open', ''); });
$('kopiClose').addEventListener('click', () => kdlg.close());
$('kopiLag').addEventListener('click', lagKopi);
$('kopiCsv').addEventListener('click', async () => {
  if (!S.nights.length) return;
  try { await window.lagreFil(`cpap-logg-netter-${iDag()}.csv`, new Blob([lagCsv(S.nights)], { type: 'text/csv;charset=utf-8' })); kopiMsg('Tabellen er laget.', 'ok'); }
  catch (e) { kopiMsg(e.message, 'err'); }
});
