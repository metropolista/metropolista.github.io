// Estaciones de Valenbisi en «Cerca de mí»: bicis y huecos libres, de los datos abiertos del Ajuntament de València.
// Se piden todas de una vez y las cercanas se buscan en el móvil, para no decirle a nadie dónde está la persona.
import { metres, walkMinutes } from './planner.js';

const LAYER = 'https://geoportal.valencia.es/server/rest/services/OPENDATA/Trafico/MapServer/228/query';
const KEY = 'bicis';
const AROUND = { max: 700, count: 4 }; // metros y estaciones
const KEEP = 60000; // ms; la fuente cambia cada 10 minutos
const OLD = 30; // minutos: con datos más viejos, mejor no decir cuántas bicis hay

/** Se activan en los ajustes; de entrada, no. */
export const showBikes = () => { try { return localStorage.getItem(KEY) === 'si'; } catch { return false; } };

/** «01/01/2027 11:40:17», hora de València: minutos que han pasado. */
function age(text) {
  const [, d, m, y, time] = text.match(/^(\d\d)\/(\d\d)\/(\d{4}) (\d\d:\d\d:\d\d)$/);
  const now = new Date().toLocaleString('sv-SE', { timeZone: 'Europe/Madrid' }).replace(' ', 'T');
  return (Date.parse(`${now}Z`) - Date.parse(`${y}-${m}-${d}T${time}Z`)) / 60000;
}

let last = null; // { at, stations }
async function stations() {
  if (last && Date.now() - last.at < KEEP) return last.stations;
  const query = new URLSearchParams({ where: '1=1', outFields: 'number,name,address,open,available,free,updated_at', outSR: 4326, geometryPrecision: 6, f: 'json' });
  const res = await fetch(`${LAYER}?${query}`, { signal: AbortSignal.timeout(15000), cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { features } = await res.json();
  const all = features.filter(({ attributes: a, geometry: g }) => a.open === 'T' && a.address?.trim() && g && // las que no tienen dirección son de pruebas
    Number.isInteger(a.available) && Number.isInteger(a.free)).map(({ attributes: a, geometry: g }) => ({
    id: a.number, lat: g.y, lon: g.x, bikes: a.available, free: a.free, updated: a.updated_at,
    name: a.address.trim().replace(/^Antiguo: /, '').replace(/\s+/g, ' '),
  }));
  if (!all.length || !(age(all[0].updated) < OLD)) throw new Error('Datos antiguos');
  last = { at: Date.now(), stations: all };
  return all;
}

/** Las estaciones más cercanas a `from`: [{ id, name, lat, lon, bikes, free, updated, walk }]. Falla si no hay datos recientes. */
export async function bikesNear(from) {
  return (await stations()).map((s) => ({ s, m: metres(from, s) })).filter((x) => x.m <= AROUND.max)
    .sort((a, b) => a.m - b.m).slice(0, AROUND.count).map(({ s, m }) => ({ ...s, walk: Math.max(1, walkMinutes(m)) }));
}
