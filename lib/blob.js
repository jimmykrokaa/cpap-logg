import { getStore } from '@netlify/blobs';

// Netlify Blobs. Én butikk for hele appen, med sterk konsistens så det som nettopp er skrevet kan leses med en gang.
const store = () => getStore({ name: 'cpap-logg', consistency: 'strong' });

export async function getBuffer(key) {
  const ab = await store().get(key, { type: 'arrayBuffer' });
  return ab ? Buffer.from(ab) : null;
}

export async function getJson(key) {
  return store().get(key, { type: 'json' });
}

export async function putBuffer(key, buf) {
  // Kopier til en egen ArrayBuffer (Buffer kan dele et større minneområde)
  await store().set(key, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

export async function putJson(key, data) {
  await store().setJSON(key, data);
}

// Skriver bare hvis nøkkelen ikke finnes. Gir false hvis den fantes fra før.
export async function putOnce(key, data) {
  const r = await store().setJSON(key, data, { onlyIfNew: true });
  return r.modified;
}

// Leser, endrer og skriver JSON uten å miste det andre skriver samtidig: har noen skrevet i mellomtiden, leses det på nytt.
// endre(data) gir den nye verdien, eller undefined hvis ingenting skal skrives.
export async function updateJson(key, endre) {
  for (let forsok = 0; forsok < 10; forsok++) {
    const naa = await store().getWithMetadata(key, { type: 'json' });
    const ny = endre(naa ? naa.data : null);
    if (ny === undefined) return;
    const r = await store().setJSON(key, ny, naa ? { onlyIfMatch: naa.etag } : { onlyIfNew: true });
    if (r.modified) return;
    await new Promise((ok) => setTimeout(ok, 50 + Math.random() * 150 * (forsok + 1)));
  }
  throw new Error('Lageret er opptatt: ' + key);
}

export async function listKeys(prefix) {
  const { blobs } = await store().list({ prefix });
  return blobs.map((b) => b.key);
}

export async function removeKeys(keys) {
  await Promise.all(keys.map((k) => store().delete(k)));
}
