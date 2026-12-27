'use strict';
/* global S, C */
// Gjør at samme kode kjører i Claude. På nettsiden gjør denne fila ingenting.
// I Claude finnes ikke /api/, så kallene dit sendes gjennom tilkoblingen «CPAP-logg», som bruker samme lager som nettsiden.
// Er den ikke koblet til, holdes opplastede netter bare i minnet til siden lukkes. Da kan endringer prøves uten å røre lageret.
(() => {
  if (!window.claude || !window.claude.use) return;
  const SRV = 'CPAP-logg';
  const IKKE_KOBLET = ['server_not_connected', 'server_not_found', 'not_in_manifest'];
  document.documentElement.classList.add('i-claude');
  const note = (t) => { const e = document.getElementById('claudeNote'); e.hidden = !t; e.textContent = t || ''; };
  const svar = (data, status = 200) => new Response(data instanceof Uint8Array ? data : JSON.stringify(data), { status });

  const til64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768)); return btoa(s); };
  const fra64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

  let mcp = null;
  async function call(tool, input) {
    const r = await mcp.callTool(SRV, tool, input);
    const p = r.payload ?? r.result?.content?.[0]?.text;
    return typeof p === 'string' ? JSON.parse(p) : p;
  }

  const felles = {
    netter: () => call('hent_netter', { filer: true }),
    lagreNetter: (b) => call('lagre_netter', b),
    natt: (q) => call('hent_nattindeks', { dato: q.dato }),
    oppsett: () => call('hent_oppsett', {}),
    lagreOppsett: (b) => call('lagre_oppsett', b),
    tolk: (b) => call('tolk', b),
    notater: () => call('hent_notater', {}),
    lagreNotat: (b) => call('lagre_notat', b),
    async raa(q) {
      const inn = { dato: q.dato, fil: q.fil, del: Number(q.del) };
      const a = await call('hent_raadata', inn);
      const start = []; for (let i = a.bit; i < a.totalt; i += a.bit) start.push(i);
      const rest = await Promise.all(start.map((s) => call('hent_raadata', { ...inn, start: s })));
      const ut = new Uint8Array(a.totalt); let o = 0;
      for (const x of [a, ...rest]) { const u = fra64(x.data); ut.set(u, o); o += u.length; }
      if (o !== a.totalt) throw new Error('Rådataene kom ikke helt fram. Prøv igjen.');
      return ut;
    },
    lagreRaa: (q, u8) => call('lagre_raadata', { dato: q.dato, fil: q.fil, del: Number(q.del), data: til64(u8) })
  };

  const rader = new Map(), filer = new Map(), notater = {};
  let oppsett = { visning: 'enkel', moduler: null, tid: { modus: 'fast', timer: 2 } };
  const minne = {
    netter: async () => ({ netter: [...rader.values()].sort((a, b) => (a.dato < b.dato ? -1 : 1)), sisteImport: null, felt: ['trykk95'] }),
    lagreNetter: async (b) => { for (const r of b.rader) rader.set(r.dato, r); return { nye: b.rader.length }; },
    natt: async () => { throw new Error('Ingen rådata for denne natta.'); },
    oppsett: async () => oppsett,
    lagreOppsett: async (b) => (oppsett = { ...oppsett, ...b }),
    tolk: async () => { throw new Error('Tolkning krever at CPAP-logg er koblet til i Claude.'); },
    notater: async () => ({ notater: { ...notater } }),
    lagreNotat: async ({ dato, tekst }) => {
      const notat = tekst.trim() ? { tekst: tekst.trim(), endret: new Date().toISOString() } : null;
      if (notat) notater[dato] = notat; else delete notater[dato];
      return { dato, notat };
    },
    raa: async (q) => { const u = filer.get([q.dato, q.fil, q.del].join()); if (!u) throw new Error('Fila finnes ikke.'); return u; },
    lagreRaa: async (q, u8) => { filer.set([q.dato, q.fil, q.del].join(), u8.slice()); return { ok: true }; }
  };

  let lager = null;
  async function start() {
    mcp = await window.claude.use('mcp');
    lager = felles;
    try {
      if (!mcp) throw { code: 'server_not_connected' };
      await felles.oppsett();
      note('');
    } catch (e) {
      if (!IKKE_KOBLET.includes(e && e.code)) {
        note('Får ikke kontakt med CPAP-lageret. Sjekk at CPAP-logg er koblet til i Claude og at du har godkjent tilgangen, og last siden på nytt.');
        throw e;
      }
      lager = minne;
      note('CPAP-logg er ikke koblet til i Claude ennå. Du kan prøve siden med SD-kortet, men nettene blir borte når siden lukkes.');
    }
    C.PART = 1024 * 1024; // mindre biter enn på nettsiden, siden de sendes som tekst
    // Ta vare på valgt natt og periode når en ny versjon av siden lastes
    const hot = window.claude.hot, d = hot && hot.data;
    if (d && d.sel) { S.sel = d.sel; S.natt.dato = d.dato; for (const [k, v] of d.utkast || []) S.utkast.set(k, v); }
    if (hot && hot.snapshot) hot.snapshot(() => ({ sel: S.sel, dato: S.natt.dato, utkast: [...S.utkast] }));
    return { innlogget: true, ai: lager === felles };
  }

  // Nedlasting går gjennom Claude, som spør før fila lagres
  window.lagreFil = async (filename, data) => {
    const d = await window.claude.use('downloads');
    if (!d) throw new Error('Nedlasting er ikke tilgjengelig her. Åpne siden på claude.ai i en nettleser.');
    try { await d.save({ filename, data }); } catch (e) {
      throw new Error(e && e.code === 'declined' ? 'Nedlastingen ble avbrutt.' : e && e.code === 'too_large' ? 'Fila er for stor til å lastes ned her. Bruk nettsiden, eller ta kopien uten pustekurvene.' : 'Kunne ikke lagre fila: ' + ((e && e.message) || 'ukjent feil'));
    }
  };

  const vanligFetch = window.fetch.bind(window);
  window.fetch = async (url, opts = {}) => {
    if (typeof url !== 'string' || !url.startsWith('/api/')) return vanligFetch(url, opts);
    const u = new URL(url, 'https://x.invalid'), navn = u.pathname.slice(5), q = Object.fromEntries(u.searchParams), post = opts.method === 'POST';
    if (navn === 'session') return svar(await start());
    const b = post && typeof opts.body === 'string' ? JSON.parse(opts.body) : null;
    try {
      if (navn === 'netter') return svar(await (post ? lager.lagreNetter(b) : lager.netter()));
      if (navn === 'oppsett') return svar(await (post ? lager.lagreOppsett(b) : lager.oppsett()));
      if (navn === 'notater') return svar(await (post ? lager.lagreNotat(b) : lager.notater()));
      if (navn === 'raa') return svar(await (post ? lager.lagreRaa(q, opts.body) : lager.raa(q)));
      if (navn === 'natt') return svar(await lager.natt(q));
      if (navn === 'tolk') return svar(await lager.tolk(b));
      return svar({ error: 'Finnes ikke' }, 404);
    } catch (e) {
      return svar({ error: (e && e.message) || 'Fikk ikke kontakt med CPAP-lageret.' }, 502);
    }
  };
})();
