import { requireLogin } from '../lib/auth.js';
import { readStore, updateStore, sortedNights, FIELDS } from '../lib/store.js';
import { removeLooseFiles } from '../lib/rawstore.js';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function clean(row) {
  if (!row || typeof row !== 'object' || !ISO.test(row.dato)) return null;
  const out = { dato: row.dato };
  for (const f of FIELDS) {
    const v = row[f];
    out[f] = typeof v === 'number' && isFinite(v) ? v : null;
  }
  if (out.ahi == null && !out.timer) return null;
  if (row.raa !== true) return null; // bare rådata fra SD-kortet tas imot
  out.raa = true;
  if (typeof row.filer === 'string') out.filer = row.filer.slice(0, 8000);
  const b = row.bunter;
  if (b && Number.isInteger(b.liten) && b.liten > 0 && b.liten <= 20) {
    out.bunter = { liten: b.liten };
    if (Number.isInteger(b.kurve) && b.kurve > 0 && b.kurve <= 20) out.bunter.kurve = b.kurve;
  }
  return out;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!requireLogin(req, res)) return;

  if (req.method === 'GET') {
    const store = await readStore();
    return res.json({ netter: sortedNights(store), sisteImport: store.importer[store.importer.length - 1] || null, felt: FIELDS });
  }

  if (req.method === 'POST') {
    const body = req.body || {};
    const rows = Array.isArray(body.rader) ? body.rader.map(clean).filter(Boolean) : [];
    if (!rows.length) return res.status(400).json({ error: 'Fant ingen gyldige netter i fila.' });
    if (rows.length > 5000) return res.status(400).json({ error: 'For mange rader i én fil.' });
    const fil = String(body.fil || '').slice(0, 120);
    const stamp = new Date().toISOString();
    const unike = [...new Map(rows.map((r) => [r.dato, r])).values()];
    const datoer = unike.map((r) => r.dato).sort();
    let logg, ryddes;
    await updateStore((store) => {
      let nye = 0, oppdatert = 0, hoppetOver = 0;
      ryddes = [];
      for (const r of unike) {
        const old = store.netter[r.dato];
        // Klienten sender bare netter som er nye, har endrede filer på kortet eller er regnet ut på nytt
        if (old && old.filer === r.filer && old.bunter && FIELDS.every((f) => old[f] === r[f])) { hoppetOver++; continue; }
        if (old) oppdatert++; else nye++;
        if (r.bunter && !(old && old.bunter)) ryddes.push(r.dato);
        store.netter[r.dato] = { ...r, importert: stamp, kilde: fil };
      }
      logg = { at: stamp, fil, nye, oppdatert, hoppetOver, fra: datoer[0], til: datoer[datoer.length - 1] };
      if (!nye && !oppdatert) return undefined;
      store.importer = [...store.importer, logg].slice(-200);
      return store;
    });
    await Promise.all(ryddes.map((d) => removeLooseFiles(d).catch(() => {})));
    return res.json(logg);
  }

  res.status(405).end();
}
