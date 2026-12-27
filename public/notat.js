'use strict';
/* global S, el, api, dagÅr, emptyMsg, NIGHT_RENDER */
// Notater per natt. Tekst som ikke er lagret, ligger i S.utkast, så den ikke forsvinner når du blar til en annen natt.
const NOTAT_MAKS = 2000;

async function lastNotater() {
  try { S.notater = (await api('/api/notater')).notater || {}; S.notatFeil = null; S.notatKlar = true; }
  catch (e) { if (e.auth) throw e; S.notatFeil = e.message; S.notatKlar = true; }
}

async function lagreNotat(dato, tekst) {
  const r = await api('/api/notater', { method: 'POST', body: JSON.stringify({ dato, tekst }) });
  if (r.notat) S.notater[dato] = r.notat; else delete S.notater[dato];
}

// Legger tilbake notater fra en sikkerhetskopi. Notater som finnes fra før, røres ikke.
async function gjenopprettNotater(fraKopi) {
  await lastNotater();
  if (S.notatFeil) throw new Error(S.notatFeil);
  let antall = 0;
  for (const [dato, x] of Object.entries(fraKopi)) {
    if (S.notater[dato] || !x || typeof x.tekst !== 'string' || !x.tekst.trim()) continue;
    await lagreNotat(dato, x.tekst.slice(0, NOTAT_MAKS));
    antall++;
  }
  if (antall) render();
  return antall;
}

NIGHT_RENDER['natt-notat'] = function (host, nc) {
  const { dato } = nc;
  if (!S.notatKlar) return emptyMsg(host, 'Henter notatet …');
  // Uten de lagrede notatene kunne et nytt notat ha erstattet et gammelt uten at du så det
  if (S.notatFeil) {
    host.dataset.dato = '';
    return emptyMsg(host, document.documentElement.classList.contains('i-claude')
      ? 'Notatene er ikke tilgjengelige her nå. De virker i Claude når den nye utgaven er publisert i Netlify.'
      : 'Kunne ikke hente notatene. Last siden på nytt.');
  }
  const lagret = () => (S.notater[dato] ? S.notater[dato].tekst : '');
  if (host.dataset.dato === dato && host.dataset.vist === lagret()) return; // behold markøren og teksten når siden tegnes på nytt
  host.dataset.dato = dato; host.dataset.vist = lagret();
  const felt = el('textarea', { id: 'notatTekst', class: 'notat', rows: '4', maxlength: String(NOTAT_MAKS), 'aria-label': 'Notat for natta ' + dagÅr(dato) });
  felt.value = S.utkast.has(dato) ? S.utkast.get(dato) : lagret();
  const msg = el('span', { class: 'msg', role: 'status', text: S.utkast.has(dato) ? 'Ikke lagret ennå.' : '' });
  const btn = el('button', { class: 'btn primary', type: 'button', text: 'Lagre notat' });
  btn.disabled = !S.utkast.has(dato);
  felt.addEventListener('input', () => {
    const endret = felt.value !== lagret();
    if (endret) S.utkast.set(dato, felt.value); else S.utkast.delete(dato);
    btn.disabled = !endret; msg.className = 'msg'; msg.textContent = endret ? 'Ikke lagret ennå.' : '';
  });
  btn.addEventListener('click', async () => {
    const tekst = felt.value;
    btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Lagrer …';
    try {
      await lagreNotat(dato, tekst);
      if (host.dataset.dato === dato) host.dataset.vist = lagret();
      if (S.utkast.get(dato) === tekst) S.utkast.delete(dato); // teksten kan ha blitt endret mens den ble lagret
      btn.disabled = !S.utkast.has(dato);
      msg.className = 'msg ok'; msg.textContent = S.utkast.has(dato) ? 'Lagret, men teksten er endret etterpå.' : tekst.trim() ? 'Lagret.' : 'Notatet er slettet.';
      render();
    } catch (e) { btn.disabled = false; if (!e.auth) { msg.className = 'msg err'; msg.textContent = 'Kunne ikke lagre: ' + e.message; } }
  });
  host.replaceChildren(el('div', { style: 'display:grid; gap:10px' }, felt, el('div', { class: 'import-row' }, btn, msg)));
};
window.addEventListener('beforeunload', (e) => { if (S.utkast.size) e.preventDefault(); });
