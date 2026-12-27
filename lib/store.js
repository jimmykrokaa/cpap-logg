import { getJson, updateJson } from './blob.js';

const PATH = 'cpap/netter.json';
export const FIELDS = ['ahi', 'timer', 'okter', 'sentrale', 'obstruktive', 'hypopneer', 'uklassifisert', 'rera',
  'trykkSnitt', 'trykkMin', 'trykkMaks', 'trykk90', 'lekkasjeSnitt', 'lekkasjeMaks', 'lekkasje90',
  'spo2Snitt', 'spo2Min', 'pulsSnitt', 'maskeTrykk', 'eprTrykk', 'pustefrekvens', 'tidevolum',
  'minuttventilasjon', 'snorking', 'flowbegrensning', 'flowbegrensning90', 'avbrudd', 'avbruddLange', 'pauseMin', 'lekkasjeStor',
  'trykk95', 'lekkasje95', 'perioder', 'csrMin', 'trykkInnstMin', 'trykkInnstMaks', 'ahiMaskin', 'sv'];

const tilStore = (data) => ({ netter: (data && data.netter) || {}, importer: (data && data.importer) || [] });

export async function readStore() {
  return tilStore(await getJson(PATH));
}

// endre(store) gir den endrede butikken, eller undefined hvis ingenting skal skrives. Kan bli kalt flere ganger.
export async function updateStore(endre) {
  await updateJson(PATH, (data) => endre(tilStore(data)));
}

export function sortedNights(store) {
  return Object.values(store.netter).sort((a, b) => (a.dato < b.dato ? -1 : 1));
}
