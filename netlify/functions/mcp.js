// Tilkoblingen «CPAP-logg» i Claude (MCP). Verktøyene kaller de samme handlerne i api/ som nettsiden bruker,
// så begge utgavene leser og skriver i samme lager med samme kontroller.
import natt from '../../api/natt.js';
import netter from '../../api/netter.js';
import notater from '../../api/notater.js';
import oppsett from '../../api/oppsett.js';
import raa from '../../api/raa.js';
import tolk from '../../api/tolk.js';
import { makeRes } from '../../lib/reqres.js';
import { metadata, register, token, hasAccess } from '../../lib/oauth.js';

const BIT = 768 * 1024; // største utsnitt av en rådatafil per kall
const VERSJONER = ['2025-06-18', '2025-03-26', '2024-11-05'];

async function kall(handler, method, { query = {}, body } = {}) {
  const res = makeRes();
  await handler({ method, headers: {}, query, body, viaClaude: true }, res);
  if (res.statusCode >= 400) {
    let t; try { t = JSON.parse(res.body).error; } catch { /* uten tekst */ }
    throw Object.assign(new Error(t || 'Kallet feilet.'), { vis: true });
  }
  return Buffer.isBuffer(res.body) ? res.body : JSON.parse(res.body);
}

const dato = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Dato, ÅÅÅÅ-MM-DD' };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const LES = { readOnlyHint: true, openWorldHint: false };
const SKRIV = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const TOOLS = {
  hent_netter: {
    description: 'Henter nøkkeltall per natt (AHI, timer, trykk, lekkasje m.m.). Velg gjerne periode med fra og til.',
    inputSchema: obj({ fra: dato, til: dato, filer: { type: 'boolean', description: 'Ta med filsignatur. Trengs bare for opplasting fra SD-kort.' } }), annotations: LES,
    async run({ fra, til, filer }) {
      const d = await kall(netter, 'GET');
      d.netter = d.netter.filter((r) => (!fra || r.dato >= fra) && (!til || r.dato <= til));
      if (!filer) { d.netter = d.netter.map(({ filer: _, ...r }) => r); delete d.felt; }
      return d;
    }
  },
  hent_nattindeks: {
    description: 'Henter fil- og øktlisten for en natt lagret i det eldste formatet.', inputSchema: obj({ dato }, ['dato']), annotations: LES,
    run: ({ dato: d }) => kall(natt, 'GET', { query: { dato: d } })
  },
  hent_raadata: {
    description: 'Henter et utsnitt av en rådatafil som base64. Brukes av CPAP-logg-siden til å tegne kurver.',
    inputSchema: obj({ dato, fil: { type: 'string' }, del: { type: 'integer', minimum: 0, maximum: 20 }, start: { type: 'integer', minimum: 0 } }, ['dato', 'fil', 'del']), annotations: LES,
    async run({ dato: d, fil, del, start = 0 }) {
      const b = await kall(raa, 'GET', { query: { dato: d, fil, del: String(del) } });
      return { totalt: b.length, bit: BIT, data: b.subarray(start, start + BIT).toString('base64') };
    }
  },
  hent_oppsett: { description: 'Henter visningsoppsettet og innstillingen for maskinens klokke.', inputSchema: obj({}), annotations: LES, run: () => kall(oppsett, 'GET') },
  lagre_oppsett: {
    description: 'Lagrer visningsoppsettet og innstillingen for maskinens klokke.',
    inputSchema: obj({ visning: { type: 'string', enum: ['enkel', 'avansert', 'egen'] }, moduler: { type: ['array', 'null'], items: { type: 'string' } }, tid: { type: 'object' } }, ['visning']), annotations: SKRIV,
    run: (b) => kall(oppsett, 'POST', { body: b })
  },
  lagre_raadata: {
    description: 'Lagrer én del av en pakket rådatafil fra SD-kortet, som base64.',
    inputSchema: obj({ dato, fil: { type: 'string' }, del: { type: 'integer', minimum: 0, maximum: 20 }, data: { type: 'string' } }, ['dato', 'fil', 'del', 'data']), annotations: SKRIV,
    run: ({ dato: d, fil, del, data }) => kall(raa, 'POST', { query: { dato: d, fil, del: String(del) }, body: Buffer.from(data, 'base64') })
  },
  lagre_netter: {
    description: 'Lagrer nøkkeltall for netter som er lest fra SD-kortet.',
    inputSchema: obj({ rader: { type: 'array', items: { type: 'object' } }, fil: { type: 'string' } }, ['rader']), annotations: SKRIV,
    run: (b) => kall(netter, 'POST', { body: b })
  },
  hent_notater: { description: 'Henter brukerens egne notater per natt.', inputSchema: obj({}), annotations: LES, run: () => kall(notater, 'GET') },
  lagre_notat: {
    description: 'Lagrer brukerens notat for én natt. Erstatter notatet som finnes fra før. Tom tekst sletter notatet.',
    inputSchema: obj({ dato, tekst: { type: 'string', maxLength: 2000 } }, ['dato', 'tekst']), annotations: { ...SKRIV, destructiveHint: true },
    run: (b) => kall(notater, 'POST', { body: b })
  },
  tolk: {
    description: 'Lager en kort AI-tolkning av en periode (fra og til) eller én natt. Sender tallene til AI-tjenesten som er satt opp for appen.',
    inputSchema: obj({ fra: dato, til: dato, natt: { type: 'object' } }), annotations: { readOnlyHint: true, openWorldHint: true },
    run: (b) => kall(tolk, 'POST', { body: b })
  }
};

async function rpc(m) {
  const svar = (result) => ({ jsonrpc: '2.0', id: m.id, result });
  const feil = (code, message) => ({ jsonrpc: '2.0', id: m?.id ?? null, error: { code, message } });
  if (!m || m.jsonrpc !== '2.0' || typeof m.method !== 'string') return feil(-32600, 'Ugyldig forespørsel');
  if (m.id === undefined) return null; // varsler besvares ikke
  if (m.method === 'initialize') {
    const v = m.params?.protocolVersion;
    return svar({ protocolVersion: VERSJONER.includes(v) ? v : VERSJONER[0], capabilities: { tools: {} }, serverInfo: { name: 'CPAP-logg', version: '1.0.0' } });
  }
  if (m.method === 'ping') return svar({});
  if (m.method === 'tools/list') return svar({ tools: Object.entries(TOOLS).map(([name, { run, ...t }]) => ({ name, ...t })) });
  if (m.method === 'tools/call') {
    const t = Object.hasOwn(TOOLS, m.params?.name) ? TOOLS[m.params.name] : null;
    if (!t) return feil(-32602, 'Ukjent verktøy');
    try {
      return svar({ content: [{ type: 'text', text: JSON.stringify(await t.run(m.params.arguments || {})) }] });
    } catch (e) {
      if (!e.vis) console.error(m.params.name, e);
      return svar({ isError: true, content: [{ type: 'text', text: e.vis ? e.message : 'Serverfeil' }] });
    }
  }
  return feil(-32601, 'Ukjent metode');
}

export default async (request) => {
  const { origin, pathname } = new URL(request.url);
  const post = request.method === 'POST';
  try {
    if (pathname.startsWith('/.well-known/')) return metadata(origin, pathname);
    if (pathname === '/oauth/register' && post) return await register(request);
    if (pathname === '/oauth/token' && post) return await token(request, origin);
    if (pathname !== '/mcp') return new Response(null, { status: 404 });
    if (!hasAccess(request, origin)) {
      return Response.json({ error: 'invalid_token' }, { status: 401, headers: { 'WWW-Authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"` } });
    }
    if (!post) return new Response(null, { status: 405, headers: { Allow: 'POST' } });
    const m = await request.json().catch(() => null);
    const ut = Array.isArray(m) ? (await Promise.all(m.map(rpc))).filter(Boolean) : await rpc(m);
    if (!ut || (Array.isArray(ut) && !ut.length)) return new Response(null, { status: 202 });
    return Response.json(ut, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    console.error('mcp', e);
    return Response.json({ error: 'server_error' }, { status: 500 });
  }
};

export const config = {
  path: ['/mcp', '/oauth/register', '/oauth/token', '/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/*',
    '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/*']
};
