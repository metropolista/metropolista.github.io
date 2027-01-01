// Por qué salida salir del metro según a dónde se va después andando.
// salidas.json lo genera scripts/salidas.py: [latitud, longitud, nombre], con el nombre vacío si no consta o es ambiguo.
import { json } from './timetable.js';
import { metres } from './planner.js';

const TIE = 25; // metros: con menos diferencia no se sabe cuál conviene, porque se mide en línea recta
let all = {};
/** No falla ni hace esperar más de un segundo: sin salidas, el trayecto sale igual. */
export const exitsReady = Promise.race([json('salidas.json').then((x) => { all = x; }, () => {}), new Promise((ok) => { setTimeout(ok, 1000); })]);

/** { names, lat, lon }: la salida de la estación `id` más cercana a `to`, o las dos si casi empatan. null si no se sabe cuál es o cómo se llama. */
export function exitFor(id, to) {
  if (!Number.isFinite(to?.lat) || !Number.isFinite(to?.lon)) return null;
  const exits = (all[id] ?? []).map(([lat, lon, name]) => ({ lat, lon, name: name.replaceAll('C/ ', 'C/\u00a0'), m: metres(to, { lat, lon }) })).sort((a, b) => a.m - b.m);
  const names = [...new Set(exits.filter((e) => e.m - exits[0].m < TIE).map((e) => e.name))];
  return !names.length || names.length > 2 || names.includes('') ? null : { names, lat: exits[0].lat, lon: exits[0].lon };
}
