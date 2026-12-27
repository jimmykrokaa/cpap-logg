'use strict';
/* global S, el, n, dagÅr, clock, d3, MODULES, MOD, PRESETS, PERIOD_RENDER, NIGHT_RENDER, frame, bars, refLine, hover, emptyMsg, selectNight, setZoom */
// Nattscore, «Maske av og på» og tilhørende moduler. Laster etter app.js og natt.js og legger seg inn i modullisten.

/* ---------- Scoren ---------- */
// Hver faktor gir 0–1, ganges med vekten og summeres til 0–100. Under fire timer med maske begrenses summen, se PER_TIME. Faktorer uten data hoppes over, og resten skaleres opp.
const pct = (x) => Math.max(0, Math.min(1, x));
const lin = (v, full, zero) => pct((v - zero) / (full - zero)); // full gir 1, zero gir 0

const SCORE_FAKTORER = [
  { id: 'bruk', navn: 'Brukstid', vekt: 40,
    fn: (r) => {
      if (r.timer == null) return null;
      const t = r.timer;
      return { f: t >= 7 ? 1 : t >= 4 ? 0.5 + 0.5 * (t - 4) / 3 : 0.5 * t / 4, verdi: `${n(t, 1)} timer med maske` };
    } },
  { id: 'ahi', navn: 'Pustehendelser (AHI)', vekt: 35,
    fn: (r) => {
      if (r.ahi == null) return null;
      const a = r.ahi;
      return { f: a <= 1 ? 1 : a <= 5 ? 1 - 0.4 * (a - 1) / 4 : a <= 15 ? 0.6 * (15 - a) / 10 : 0, verdi: `AHI ${n(a, 2)}` };
    } },
  { id: 'lekkasje', navn: 'Maskelekkasje', vekt: 10,
    fn: (r) => {
      if (r.lekkasjeStor != null) return { f: lin(r.lekkasjeStor, 0, 20), verdi: `${n(r.lekkasjeStor, 1)} % av tiden over 24 L/min` };
      if (r.lekkasje90 != null) return { f: lin(r.lekkasje90, 6, 24), verdi: `90 %-lekkasje ${n(r.lekkasje90, 1)} L/min` };
      return null;
    } },
  { id: 'avtak', navn: 'Maske av og på', vekt: 10,
    fn: (r) => {
      const a = r.avbrudd != null ? r.avbrudd : r.okter != null ? Math.max(0, r.okter - 1) : null;
      if (a == null) return null;
      // Avbrudd på tre minutter eller mer teller fullt, kortere (for eksempel justering av masken) teller 40 %
      const eff = r.avbruddLange != null ? r.avbruddLange + 0.4 * (a - r.avbruddLange) : a;
      const tabell = [1, 0.9, 0.8, 0.65, 0.5, 0.35, 0.2, 0];
      const i = Math.min(7, eff), lo = Math.floor(i), hi = Math.min(7, lo + 1);
      const f = tabell[lo] + (tabell[hi] - tabell[lo]) * (i - lo);
      return { f, verdi: a === 0 ? 'Ingen avbrudd' : `Tatt av ${a} ${a === 1 ? 'gang' : 'ganger'} underveis` + (r.avbruddLange != null ? `, ${r.avbruddLange} på tre minutter eller mer` : '') + (r.pauseMin != null ? `, ${n(r.pauseMin, 0)} min totalt` : '') };
    } },
  { id: 'luftvei', navn: 'Luftveier (flowbegrensning, RERA og snorking)', vekt: 5,
    fn: (r) => {
      const deler = [];
      if (r.flowbegrensning90 != null) deler.push([5, lin(r.flowbegrensning90, 0.1, 0.5)]);
      if (r.snorking != null) deler.push([2, lin(r.snorking, 0.1, 1)]);
      if (r.rera != null && r.timer) deler.push([3, lin(r.rera / r.timer, 0.5, 5)]);
      if (!deler.length) return null;
      const w = deler.reduce((s, d) => s + d[0], 0);
      return { f: deler.reduce((s, d) => s + d[0] * d[1], 0) / w, verdi: `Flowbegrensning ${n(r.flowbegrensning90, 2)}, snorking ${n(r.snorking, 2)}` + (r.rera != null ? `, ${r.rera} RERA` : '') };
    } }
];
const PER_TIME = 20; // under fire timer med maske gir natta høyst så mange poeng per time

function nattScore(r) {
  const deler = [];
  let sum = 0, vekt = 0;
  for (const f of SCORE_FAKTORER) {
    const x = f.fn(r);
    if (!x) { deler.push({ id: f.id, navn: f.navn, vekt: f.vekt, mangler: true }); continue; }
    deler.push({ id: f.id, navn: f.navn, vekt: f.vekt, f: x.f, poeng: x.f * f.vekt, verdi: x.verdi });
    sum += x.f * f.vekt; vekt += f.vekt;
  }
  let total = vekt ? (sum / vekt) * 100 : null;
  const grense = r.timer != null && r.timer < C.TIMER ? PER_TIME * r.timer : null;
  const begrenset = total != null && grense != null && total > grense;
  if (total != null) total = Math.round(begrenset ? grense : total);
  return { total, begrenset, ...scoreBand(total), deler };
}
function scoreBand(t) {
  if (t == null) return { navn: 'Ukjent', farge: '--fg-3', serie: 'muted' };
  if (t >= 85) return { navn: 'Svært bra', farge: '--good', serie: 's3' };
  if (t >= 70) return { navn: 'Bra', farge: '--accent-ink', serie: 's1' };
  if (t >= 50) return { navn: 'Middels', farge: '--warn', serie: 's4' };
  return { navn: 'Svak', farge: '--bad', serie: 'bad-mark' };
}
window.nattScore = nattScore;
window.scoreBand = scoreBand;

/* ---------- Registrer modulene ---------- */
function plasser(mod, etter) {
  MODULES.push(mod); MOD.set(mod.id, mod);
  const i = MODULES.indexOf(mod); MODULES.splice(i, 1);
  const j = etter ? MODULES.findIndex((m) => m.id === etter) + 1 : MODULES.findIndex((m) => m.del === mod.del);
  MODULES.splice(j, 0, mod);
}
plasser({ id: 'natt-score', del: 'natt', navn: 'Nattscore', wide: true });
plasser({ id: 'natt-avtak', del: 'natt', navn: 'Maske av og på', raa: true, note: 'Hver gang masken ble tatt av underveis, og hvor lenge den var av. Opphold på mer enn to timer regnes ikke som avbrudd. Maskinen starter en ny økt hver gang masken settes på igjen.' }, 'natt-tidslinje');
plasser({ id: 'score', del: 'periode', navn: 'Score per natt', note: 'Samlet score fra 0 til 100 per natt. Klikk på en søyle for å se hva scoren består av.',
  legend: [['s3', 'Svært bra (85+)'], ['s1', 'Bra (70–84)'], ['s4', 'Middels (50–69)'], ['bad-mark', 'Under 50']] }, 'nokkeltall');
PRESETS.enkel = ['natt-score', 'natt-sammendrag', 'natt-tidslinje', 'natt-trykk', 'natt-notat', 'nokkeltall', 'score', 'ahi', 'timer'];
plasser({ id: 'natt-notat', del: 'natt', navn: 'Notat', note: 'Skriv det du vil huske om natta, for eksempel ny maske, forkjølelse eller alkohol.' }, 'natt-hendelser');
PRESETS.avansert = MODULES.map((m) => m.id);

/* ---------- Nattscore-modulen ---------- */
const sek = (s) => (s < 90 ? `${Math.round(s)} sek` : `${Math.round(s / 60)} min`);

NIGHT_RENDER['natt-score'] = function (host, nc) {
  const sc = nattScore(nc.sum);
  const stor = el('div', { class: 'score-stor' }, el('span', { class: 'score-tall', text: sc.total == null ? '–' : String(sc.total) }), el('span', { class: 'score-av', text: '/ 100' }));
  stor.style.color = `var(${sc.farge})`;
  const tilgjengelige = sc.deler.filter((d) => !d.mangler);
  const svakest = tilgjengelige.slice().sort((a, b) => (a.f) - (b.f))[0];
  const tekst = sc.begrenset ? `Masken var på i under ${C.TIMER} timer, så scoren kan ikke bli høyere enn ${sc.total}.` : svakest && svakest.f < 0.9 ? `Det som trekker mest ned: ${svakest.navn.toLowerCase()}.` : 'Ingen faktorer trekker nevneverdig ned.';
  const venstre = el('div', { class: 'score-hode' }, stor, el('div', {}, el('div', { class: 'score-navn', text: sc.navn }), el('div', { class: 'note', style: 'margin:2px 0 0', text: tekst })));
  const liste = el('div', { class: 'score-liste' });
  for (const d of sc.deler) {
    const rad = el('div', { class: 'score-rad' });
    const topp = el('div', { class: 'score-topp' }, el('span', { text: d.navn }), el('b', { text: d.mangler ? 'ingen data' : `${n(d.poeng, 1)} av ${d.vekt}` }));
    const bar = el('div', { class: 'score-bar' }, el('i'));
    if (!d.mangler) { bar.firstChild.style.width = Math.round(d.f * 100) + '%'; bar.firstChild.style.background = `var(--${scoreBand(d.f * 100).serie})`; }
    rad.append(topp, bar, el('div', { class: 'note', style: 'margin:2px 0 0', text: d.mangler ? 'Tallet finnes ikke for denne natta, og faktoren er holdt utenfor.' : d.verdi }));
    liste.append(rad);
  }
  host.replaceChildren(el('div', { class: 'score-boks' }, venstre, liste));
};

/* ---------- Maske av og på ---------- */
NIGHT_RENDER['natt-avtak'] = function (host, nc) {
  const p = CPAPEDF.perioder(nc.data.sessions), gaps = p.avbrudd;
  if (!p.hoved) return emptyMsg(host, 'Ingen økter denne natta.');
  const sum = gaps.reduce((s, g) => s + (g.til - g.fra), 0);
  const spenn = (x) => `${clock(x[0].start)}–${clock(x[x.length - 1].end)}`;
  const oppsummering = el('p', { style: 'margin:0 0 8px' }, el('b', { text: gaps.length ? `Tatt av ${gaps.length} ${gaps.length === 1 ? 'gang' : 'ganger'} underveis` : 'Ikke tatt av underveis' }),
    document.createTextNode((gaps.length ? `, ${sek(sum)} uten maske til sammen.` : '.') + (p.alle.length > 1
      ? ` Masken var på i ${p.alle.length} perioder: ${p.alle.map(spenn).join(', ')}. Opphold på mer enn to timer skiller periodene og regnes ikke som avbrudd.`
      : ` Satt på ${clock(p.hoved[0].start)}, tatt av for natta ${clock(p.hoved[p.hoved.length - 1].end)}.`)));
  const tb = el('tbody');
  gaps.forEach((g, i) => tb.append(el('tr', { class: 'click', tabindex: '0', onclick: () => setZoom([g.fra - 120, g.til + 120]) },
    el('td', { text: String(i + 1) }), el('td', { text: clock(g.fra, true) }), el('td', { text: clock(g.til, true) }), el('td', { text: sek(g.til - g.fra) }))));
  const kids = [oppsummering];
  if (gaps.length) kids.push(el('div', { class: 'tablewrap', style: 'max-height:260px' }, el('table', {},
    el('thead', {}, el('tr', {}, el('th', { text: '#' }), el('th', { text: 'Tatt av' }), el('th', { text: 'Satt på igjen' }), el('th', { text: 'Varighet' }))), tb)));
  host.replaceChildren(...kids);
};

// Legg til en flis i «Nattens tall»
const origSammendrag = NIGHT_RENDER['natt-sammendrag'];
NIGHT_RENDER['natt-sammendrag'] = function (host, nc) {
  origSammendrag(host, nc);
  const rad = host.querySelector('.tiles');
  if (!rad || !nc.data) return;
  const p = CPAPEDF.perioder(nc.data.sessions);
  if (!p.hoved) return;
  const antall = p.avbrudd.length, pause = p.avbrudd.reduce((s, g) => s + g.til - g.fra, 0);
  const slutt = `tatt av for ${p.alle.length > 1 ? 'hovedperioden' : 'natta'} ${clock(p.hoved[p.hoved.length - 1].end)}`;
  rad.append(el('div', { class: 'tile' }, el('span', { class: 'lbl', text: 'Maske tatt av' }),
    el('span', { class: 'big' }, String(antall), el('span', { class: 'unit', text: antall === 1 ? 'gang' : 'ganger' })),
    el('span', { class: 'sub', text: (antall ? `${sek(pause)} uten maske, ${slutt}` : slutt[0].toUpperCase() + slutt.slice(1)) + (p.alle.length > 1 ? `. Brukt i ${p.alle.length} perioder` : '') })));
};

/* ---------- Periodevisning ---------- */
PERIOD_RENDER.score = function (host, ctx) {
  const { R, keys, col } = ctx;
  const T = R.map((r) => ({ ...r, sc: nattScore(r) }));
  const f = frame(host, { keys, yMax: 100 });
  const farge = (t) => ({ s3: col.s3, s1: col.s1, s4: col.s4, 'bad-mark': col.bad, muted: col.muted }[scoreBand(t).serie]);
  bars(f, T.map((r) => ({ ...r, score: r.sc.total })), 'dato', 'score', (r) => farge(r.sc.total));
  refLine(f, 85, '85'); refLine(f, 70, '70');
  hover(f, T, 'dato', (r) => ({ head: dagÅr(r.dato), lines: [[farge(r.sc.total), `Score (${r.sc.navn}${r.sc.begrenset ? ', kort natt' : ''})`, String(r.sc.total ?? '–')], ...r.sc.deler.filter((d) => !d.mangler).map((d) => [null, d.navn.split(' (')[0], `${n(d.poeng, 1)}/${d.vekt}`])] }));
};

const origNokkel = PERIOD_RENDER.nokkeltall;
PERIOD_RENDER.nokkeltall = function (host, ctx) {
  origNokkel(host, ctx);
  const rad = host.querySelector('.tiles');
  if (!rad) return;
  const tall = ctx.rows.map((r) => nattScore(r).total).filter((x) => x != null);
  if (!tall.length) return;
  const snitt = tall.reduce((s, x) => s + x, 0) / tall.length;
  const b = scoreBand(snitt);
  const stor = el('span', { class: 'big', text: n(snitt, 0) });
  stor.style.color = `var(${b.farge})`;
  rad.append(el('div', { class: 'tile' }, el('span', { class: 'lbl', text: 'Snittscore' }), stor, el('span', { class: 'sub', text: `${b.navn}. Best ${Math.max(...tall)}, svakest ${Math.min(...tall)}.` })));
};

const origTabell = PERIOD_RENDER.tabell;
PERIOD_RENDER.tabell = function (host, ctx) {
  origTabell(host, ctx);
  const rader = ctx.rows.slice().reverse();
  const tr0 = host.querySelector('thead tr');
  if (!tr0) return;
  tr0.querySelector('th').after(el('th', { text: 'Score' }));
  host.querySelectorAll('tbody tr').forEach((tr, i) => {
    const sc = nattScore(rader[i]);
    const td = el('td', { text: String(sc.total ?? '–') });
    td.style.color = `var(${sc.farge})`; td.style.fontWeight = '600';
    tr.children[0].after(td);
    const notat = S.notater[rader[i].dato];
    if (notat) { tr.children[0].append(' ✎'); tr.title = notat.tekst; }
  });
};

// Score i nattvelgeren
const origRenderNight = window.renderNight;
window.renderNight = function () {
  origRenderNight();
  const sel = document.getElementById('nightSelect');
  if (!sel) return;
  for (const o of sel.options) {
    const r = S.have.get(o.value);
    if (r) o.textContent = `${dagÅr(o.value)} · score ${nattScore(r).total ?? '–'}${S.notater[o.value] ? ' ✎' : ''}`;
  }
};
