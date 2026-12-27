// Innlogging for tilkoblingen «CPAP-logg» i Claude (OAuth 2.1 med PKCE). Ingenting lagres på serveren
// unntatt brukte engangskoder: klient, kode og nøkler er signerte tekster. Passordet skrives bare på vår egen side.
import crypto from 'node:crypto';
import { passwordMatches } from './auth.js';
import { putOnce } from './blob.js';

// Bare Claude får koder tilbake
const TILBAKE = new Set(['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']);
const KODE = 120, TILGANG = 3600, FORNY = 90 * 24 * 3600; // sekunder
const now = () => Math.floor(Date.now() / 1000);

// Passordet er alltid med i nøkkelen, så et nytt passord logger ut Claude
function key() {
  const p = process.env.APP_PASSWORD;
  if (!p) throw new Error('APP_PASSWORD er ikke satt');
  return crypto.createHash('sha256').update(`cpap-logg:claude:${process.env.SESSION_SECRET || ''}:${p}`).digest();
}
const mac = (v) => crypto.createHmac('sha256', key()).update(v).digest();
function seal(type, data, ttl) {
  const v = Buffer.from(JSON.stringify({ ...data, type, exp: now() + ttl })).toString('base64url');
  return `${v}.${mac(v).toString('base64url')}`;
}
function open(type, token) {
  const [v, sig, rest] = String(token || '').split('.');
  if (!v || !sig || rest !== undefined) return null;
  const got = Buffer.from(sig, 'base64url'), good = mac(v);
  if (got.length !== good.length || !crypto.timingSafeEqual(got, good)) return null;
  const d = JSON.parse(Buffer.from(v, 'base64url').toString('utf8'));
  return d.type === type && d.exp > now() ? d : null;
}

const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
const oauthError = (error, status = 400) => json({ error }, status);

export function metadata(origin, path) {
  if (path.startsWith('/.well-known/oauth-protected-resource')) {
    return json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ['header'] });
  }
  return json({
    issuer: origin, authorization_endpoint: `${origin}/oauth/authorize`, token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`, response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none']
  });
}

export async function register(request) {
  const b = await request.json().catch(() => null);
  const uris = b && Array.isArray(b.redirect_uris) ? b.redirect_uris : [];
  if (!uris.length || !uris.every((u) => TILBAKE.has(u))) return oauthError('invalid_redirect_uri');
  return json({
    client_id: seal('klient', { uris }, 10 * 365 * 24 * 3600), client_name: 'Claude', redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none'
  }, 201);
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FELT = ['response_type', 'client_id', 'redirect_uri', 'state', 'code_challenge', 'code_challenge_method', 'resource'];

function page(body, status = 200) {
  return new Response(`<!doctype html><html lang="nb"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Koble CPAP-logg til Claude</title>
<style>:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:26rem;margin:12vh auto;padding:0 16px}h1{font-size:1.5rem}input,button{font:inherit;width:100%;box-sizing:border-box;padding:10px;margin-top:8px;border-radius:6px;border:1px solid #8a939d}button{background:#1c5cab;color:#fff;border:0;font-weight:600}.err{color:light-dark(#c03030,#ff7b7b)}</style></head><body>${body}</body></html>`, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai https://claude.com; frame-ancestors 'none'; base-uri 'none'"
    }
  });
}

export async function authorize(request, origin) {
  const p = request.method === 'POST' ? new URLSearchParams(await request.text()) : new URL(request.url).searchParams;
  const klient = open('klient', p.get('client_id'));
  const uri = p.get('redirect_uri');
  const ok = klient && klient.uris.includes(uri) && TILBAKE.has(uri) && p.get('response_type') === 'code' &&
    p.get('code_challenge_method') === 'S256' && /^[\w-]{43}$/.test(p.get('code_challenge') || '');
  if (!ok) return page('<h1>Lenken er ikke gyldig</h1><p>Start tilkoblingen på nytt fra Claude.</p>', 400);
  let feil = '';
  if (request.method === 'POST') {
    if (passwordMatches(p.get('passord'))) {
      const to = new URL(uri);
      to.searchParams.set('code', seal('kode', { id: crypto.randomUUID(), klient: p.get('client_id'), uri, cc: p.get('code_challenge'), aud: origin }, KODE));
      if (p.get('state') != null) to.searchParams.set('state', p.get('state'));
      return new Response(null, { status: 302, headers: { Location: to.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
    }
    await new Promise((r) => setTimeout(r, 800));
    feil = '<p class="err" role="alert">Feil passord. Prøv igjen.</p>';
  }
  const skjult = FELT.filter((k) => p.get(k) != null).map((k) => `<input type="hidden" name="${k}" value="${esc(p.get(k))}">`).join('');
  return page(`<h1>Koble CPAP-logg til Claude</h1><p>Claude får lese og lagre CPAP-dataene dine. Bruk samme passord som på nettsiden. Claude får ikke se passordet.</p>${feil}
<form method="post" action="/oauth/authorize">${skjult}<label>Passord<input type="password" name="passord" autocomplete="current-password" required autofocus></label><button>Koble til</button></form>`, feil ? 401 : 200);
}

export async function token(request, origin) {
  const p = new URLSearchParams(await request.text());
  let klient;
  if (p.get('grant_type') === 'authorization_code') {
    const k = open('kode', p.get('code'));
    const cc = crypto.createHash('sha256').update(p.get('code_verifier') || '').digest('base64url');
    if (!k || k.aud !== origin || k.klient !== p.get('client_id') || k.uri !== p.get('redirect_uri') || k.cc !== cc) return oauthError('invalid_grant');
    if (!(await putOnce(`oauth/brukt/${k.id}`, { exp: k.exp }))) return oauthError('invalid_grant');
    klient = k.klient;
  } else if (p.get('grant_type') === 'refresh_token') {
    const f = open('forny', p.get('refresh_token'));
    if (!f || f.aud !== origin || (p.get('client_id') && f.klient !== p.get('client_id'))) return oauthError('invalid_grant');
    klient = f.klient;
  } else return oauthError('unsupported_grant_type');
  return json({
    access_token: seal('tilgang', { aud: origin }, TILGANG), token_type: 'Bearer', expires_in: TILGANG,
    refresh_token: seal('forny', { aud: origin, klient }, FORNY)
  });
}

export function hasAccess(request, origin) {
  const m = /^Bearer (.+)$/i.exec(request.headers.get('authorization') || '');
  const t = m && open('tilgang', m[1]);
  return !!t && t.aud === origin;
}
