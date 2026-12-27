import { requireLogin } from '../lib/auth.js';
import { getJson, updateJson } from '../lib/blob.js';
import { validDato } from '../lib/rawstore.js';

const PATH = 'cpap/notater.json';
const MAKS = 2000; // tegn per notat

// Notater per natt: { "2026-11-04": { tekst, endret } }
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!requireLogin(req, res)) return;

  if (req.method === 'GET') return res.json({ notater: (await getJson(PATH)) || {} });

  if (req.method === 'POST') {
    const { dato, tekst } = req.body || {};
    if (!validDato(dato) || typeof tekst !== 'string') return res.status(400).json({ error: 'Ugyldig notat.' });
    const t = tekst.trim();
    if (t.length > MAKS) return res.status(400).json({ error: `Notatet er for langt. Det kan ha høyst ${MAKS} tegn.` });
    const notat = t ? { tekst: t, endret: new Date().toISOString() } : null; // tom tekst sletter notatet
    await updateJson(PATH, (data) => {
      const alle = data || {};
      if (notat) alle[dato] = notat; else delete alle[dato];
      return alle;
    });
    return res.json({ dato, notat });
  }

  res.status(405).end();
}
