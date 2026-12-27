'use strict';
/* global d3, S, C, $, el, n, dag, dagÅr, range, inRange, daysBetween, samletAhi, omrade, utdatert */
// Rapport til lege eller søvnklinikk for perioden som er valgt. Kan skrives ut eller lastes ned som én fil.
const RAPPORT_CSS = `
.rapport { background: #fff; color: #14181d; font: 13px/1.45 "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif; max-width: 190mm; margin: 0 auto; padding: 24px; box-sizing: border-box; color-scheme: light; }
.rapport h1 { font-size: 22px; margin: 0; } .rapport h2 { font-size: 15px; margin: 22px 0 6px; break-after: avoid; }
.rapport p { margin: 4px 0; } .rapport .r-dempet { color: #59626d; font-size: 12px; }
.rapport .r-person { display: flex; flex-wrap: wrap; gap: 10px 28px; margin: 14px 0 0; } .rapport .r-person span { flex: 1 1 220px; border-bottom: 1px solid #8a939d; padding-bottom: 2px; }
.rapport .r-tabell { overflow-x: auto; }
.rapport table { border-collapse: collapse; width: 100%; font-size: 12px; } .rapport th, .rapport td { font-family: inherit; text-align: right; padding: 4px 6px; border-bottom: 1px solid #d9dee4; vertical-align: top; white-space: normal; background: none; color: inherit; position: static; }
.rapport th:first-child, .rapport td:first-child, .rapport .r-v { text-align: left; } .rapport td:first-child { white-space: nowrap; }
.rapport .r-tall td { text-align: left; white-space: normal; } .rapport .r-tall td:first-child { width: 36%; color: #59626d; white-space: normal; }
.rapport tr { break-inside: avoid; } .rapport thead { display: table-header-group; } .rapport svg { display: block; width: 100%; height: auto; } .rapport figure { margin: 8px 0; break-inside: avoid; } .rapport figcaption { font-weight: 600; font-size: 12px; }
@page { size: A4; margin: 14mm; } @media print { .rapport { padding: 0; max-width: none; } }`;

const veid = (rows, k) => { const v = rows.filter((r) => r[k] != null && r.timer > 0), t = v.reduce((s, r) => s + r.timer, 0); return t ? v.reduce((s, r) => s + r[k] * r.timer, 0) / t : null; };

function rapportGraf(tittel, rows, fra, dager, felt, grense, enhet) {
  const W = 700, H = 130, m = { l: 30, r: 4, t: 8, b: 20 };
  const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', tittel);
  const maks = Math.max(d3.max(rows, (r) => r[felt]) || 0, grense) * 1.05;
  const y = d3.scaleLinear([0, maks], [H - m.b, m.t]), bredde = (W - m.l - m.r) / dager;
  const x = (dato) => m.l + daysBetween(fra, dato) * bredde;
  const tekst = (tx, ty, t, anker) => svg.append('text').attr('x', tx).attr('y', ty).attr('text-anchor', anker).attr('font-size', 10).attr('fill', '#59626d').text(t);
  for (const t of y.ticks(4)) { svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(t)).attr('y2', y(t)).attr('stroke', '#e6eaee'); tekst(m.l - 5, y(t) + 3, n(t, 0), 'end'); }
  for (const r of rows) if (r[felt] != null) svg.append('rect').attr('x', x(r.dato) + bredde * 0.12).attr('width', bredde * 0.76).attr('y', y(r[felt])).attr('height', H - m.b - y(r[felt])).attr('fill', '#2a6cb8');
  svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(grense)).attr('y2', y(grense)).attr('stroke', '#b3372f').attr('stroke-dasharray', '4 3');
  const hver = Math.max(1, Math.ceil(dager / 9));
  for (let i = 0; i < dager; i += hver) tekst(m.l + (i + 0.5) * bredde, H - 5, dag(addDays(fra, i)), i ? (i > dager - hver / 2 ? 'end' : 'middle') : 'start');
  return el('figure', {}, el('figcaption', { text: `${tittel}. Stiplet linje: ${grense} ${enhet}` }), svg.node());
}

function lagRapport({ notater, tabell }) {
  const g = range(), rows = S.nights.filter((r) => inRange(r, g)), dager = daysBetween(g.from, g.to) + 1;
  const t = rows.reduce((s, r) => s + (r.timer || 0), 0), minst4 = rows.filter((r) => r.timer >= C.TIMER).length;
  const perTime = (k) => (t ? n(rows.reduce((s, r) => s + (r[k] || 0), 0) / t, 2) : '–');
  const pst = (a, b) => (b ? Math.round((a / b) * 100) : 0);
  const rot = el('article', { class: 'rapport', lang: 'nb' }, el('style', { text: RAPPORT_CSS }));
  rot.append(el('h1', { text: 'CPAP-rapport' }), el('p', { text: `${dagÅr(g.from)} – ${dagÅr(g.to)} · ${dager} døgn` }),
    el('p', { class: 'r-dempet', text: `Laget ${dagÅr(iDag())} med appen CPAP-logg, ut fra filene på SD-kortet i en ResMed AirSense.` }),
    el('div', { class: 'r-person' }, el('span', { text: 'Navn:' }), el('span', { text: 'Fødselsdato:' })));
  if (!rows.length) { rot.append(el('p', { text: 'Ingen netter i perioden.' })); return rot; }

  const omr = [];
  for (const r of rows) { const o = omrade(r); if (o && (!omr.length || omr[omr.length - 1].o !== o)) omr.push({ o, fra: r.dato }); }
  const utenInnst = rows.filter((r) => !omrade(r)).length;
  const csr = rows.reduce((s, r) => s + (r.csrMin || 0), 0);
  const uten95 = rows.filter((r) => r.lekkasje95 == null).length;
  const linjer = (rader) => { const tb = el('tbody'); for (const [a, b] of rader) tb.append(el('tr', {}, el('td', { text: a }), el('td', { text: b }))); return el('table', { class: 'r-tall' }, tb); };
  rot.append(el('h2', { text: 'Bruk' }), linjer([
    ['Døgn med bruk', `${rows.length} av ${dager} (${pst(rows.length, dager)} %)`],
    ['Døgn med minst 4 timer', `${minst4} av ${dager} (${pst(minst4, dager)} %)`],
    ['Tid med maske i snitt', `${n(t / rows.length, 1)} timer på døgn med bruk, ${n(t / dager, 1)} timer på alle døgn`]
  ]), el('h2', { text: 'Behandling' }), linjer([
    ['AHI (per time med maske)', `${n(samletAhi(rows), 2)} for hele perioden`],
    ['Fordeling per time', `obstruktive apnéer ${perTime('obstruktive')}, sentrale apnéer ${perTime('sentrale')}, hypopnéer ${perTime('hypopneer')}, uklassifiserte apnéer ${perTime('uklassifisert')}`],
    ['RERA per time (ikke med i AHI)', perTime('rera')],
    ['Cheyne-Stokes-pust', rows.some((r) => r.csrMin != null) ? (csr ? `${n(csr, 0)} minutter til sammen` : 'ikke registrert') : 'ikke regnet ut'],
    ['Innstilt trykk (cmH₂O)', omr.length ? omr.map((x) => `${x.o} fra ${dagÅr(x.fra)}`).join('; ') + (utenInnst ? `. Ukjent for ${utenInnst} døgn` : '') : 'ikke kjent'],
    ['Trykk (cmH₂O)', `snitt ${n(veid(rows, 'trykkSnitt'), 1)}, 95-persentil ${n(veid(rows, 'trykk95'), 1)}, høyeste ${n(d3.max(rows, (r) => r.trykkMaks), 1)}`],
    ['Lekkasje (L/min)', `95-persentil ${n(veid(rows, 'lekkasje95'), 1)}. Over 24 L/min ${n(veid(rows, 'lekkasjeStor'), 1)} % av tiden`],
    ['Pust', `${n(veid(rows, 'pustefrekvens'), 1)} pust/min, tidevolum ${n(veid(rows, 'tidevolum'), 0)} mL, minuttventilasjon ${n(veid(rows, 'minuttventilasjon'), 1)} L/min`]
  ]));
  if (uten95) rot.append(el('p', { class: 'r-dempet', text: `95-persentilene mangler for ${uten95} av ${rows.length} døgn, som er regnet ut med en eldre utgave av appen.` }));
  rot.append(el('h2', { text: 'Utvikling' }), rapportGraf('AHI per døgn', rows, g.from, dager, 'ahi', C.AHI, 'per time'), rapportGraf('Timer med maske per døgn', rows, g.from, dager, 'timer', C.TIMER, 'timer'));
  if (tabell) {
    const kol = [['Døgn fra', (r) => dagÅr(r.dato)], ['Timer', (r) => n(r.timer, 1)], ['AHI', (r) => n(r.ahi, 1)], ['Obstr.', (r) => n(r.obstruktive, 0)], ['Sentr.', (r) => n(r.sentrale, 0)], ['Hypop.', (r) => n(r.hypopneer, 0)], ['Uklass.', (r) => n(r.uklassifisert, 0)], ['RERA', (r) => n(r.rera, 0)],
      ['Trykk 95 %', (r) => n(r.trykk95, 1)], ['Lekk. 95 %', (r) => n(r.lekkasje95, 1)], ['Avbrudd', (r) => n(r.avbrudd, 0)]];
    rot.append(el('h2', { text: 'Døgn for døgn' }), el('div', { class: 'r-tabell' }, el('table', {}, el('thead', {}, el('tr', {}, ...kol.map(([t2]) => el('th', { text: t2 })))),
      el('tbody', {}, ...rows.map((r) => el('tr', {}, ...kol.map(([, f]) => el('td', { text: f(r) }))))))));
  }
  const nt = notater ? rows.filter((r) => S.notater[r.dato]) : [];
  if (nt.length) rot.append(el('h2', { text: 'Egne notater' }), el('table', {}, el('tbody', {}, ...nt.map((r) => el('tr', {}, el('td', { text: dagÅr(r.dato) }), el('td', { class: 'r-v', style: 'white-space:pre-wrap', text: S.notater[r.dato].tekst }))))));
  rot.append(el('h2', { text: 'Om tallene' }), el('p', { class: 'r-dempet', text: 'Hendelsene er registrert av maskinen selv og er ikke kontrollert av helsepersonell. AHI er regnet per time med maske, fordi maskinen ikke måler søvn. Sentrale apnéer er maskinens anslag på pustestopp med åpen luftvei. Snitt over flere døgn er vektet etter timer med maske, og 95-persentilene er snittet av døgnenes persentiler. Avbrudd er pauser på inntil to timer. Et døgn går fra klokka 12 til 12.' }));
  return rot;
}

function visRapport() { $('rapportInnhold').replaceChildren(lagRapport({ notater: $('rapportNotater').checked, tabell: $('rapportTabell').checked })); }
$('rapportBtn').addEventListener('click', () => {
  if (!S.nights.length) return;
  $('rapportMsg').textContent = '';
  visRapport();
  document.body.classList.add('viser-rapport'); $('rapport').hidden = false; window.scrollTo(0, 0); $('rapportTilbake').focus();
});
function lukkRapport() { document.body.classList.remove('viser-rapport'); $('rapport').hidden = true; $('rapportInnhold').replaceChildren(); }
$('rapportTilbake').addEventListener('click', lukkRapport);
['rapportNotater', 'rapportTabell'].forEach((id) => $(id).addEventListener('change', visRapport));
$('rapportSkriv').addEventListener('click', () => window.print());
$('rapportLast').addEventListener('click', async () => {
  const g = range(), m = $('rapportMsg');
  const html = `<!doctype html><html lang="nb"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>CPAP-rapport ${g.from} – ${g.to}</title></head><body style="margin:0">${$('rapportInnhold').innerHTML}</body></html>`;
  try { await window.lagreFil(`cpap-rapport-${g.from}-${g.to}.html`, new Blob([html], { type: 'text/html;charset=utf-8' })); m.className = 'msg ok'; m.textContent = 'Lagret. Åpne fila i nettleseren for å skrive den ut.'; }
  catch (e) { m.className = 'msg err'; m.textContent = e.message; }
});
const rapportLogin = window.showLogin;
window.showLogin = function () { lukkRapport(); if (kdlg.open) kdlg.close(); return rapportLogin(); };
