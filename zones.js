// Zona tarifaria que necesita un viaje. Reglas de Metrovalencia (preguntas frecuentes y tarifas):
// el billete debe incluir todas las zonas por las que se pasa, no solo las de los extremos; las estaciones de solape
// (A y B a la vez) cuentan como la más favorable, y el aeropuerto solo existe como B+ o AB+. La EMT es toda zona A.
// La zona de cada estación viene del GTFS oficial (horarios/metro/paradas.json).
import { PATTERNS } from './network.js';
import { json } from './timetable.js';

const routes = PATTERNS.map(([line, s]) => ({ line, stops: s.split(' ') }));
export const loadZones = async () => new Map((await json('horarios/metro/paradas.json')).map((s) => [s[0], s[5]]));

/** Estaciones de un trayecto en metro, extremos incluidos, o null si no se sabe por dónde va. */
function through(l) {
  const [a, b] = [l.fromId ?? l.from, l.toId ?? l.to];
  for (const line of String(l.line).split('/')) {
    for (const r of routes) {
      if (r.line !== line) continue;
      const i = r.stops.indexOf(a);
      const j = r.stops.indexOf(b, i + 1);
      if (i >= 0 && j > i) return r.stops.slice(i, j + 1);
    }
  }
  return null;
}

/** «A», «B», «A o B», «AB», «B+» o «AB+»; null si falta algún dato: mejor no decir nada que equivocarse. */
export function zoneOf(plan, zones) {
  const need = new Set();
  const rides = plan.legs.filter((l) => l.mode !== 'walk');
  if (!rides.length) return null;
  for (const l of rides) {
    if (l.mode === 'bus') { need.add('A'); continue; }
    const path = through(l);
    if (!path) return null;
    for (const id of path) {
      const z = zones.get(id);
      if (!['A', 'B', 'A B', '+'].includes(z)) return null;
      if (z !== 'A B') need.add(z);
    }
  }
  if (need.has('+')) return need.has('A') ? 'AB+' : 'B+';
  return need.has('A') ? (need.has('B') ? 'AB' : 'A') : need.has('B') ? 'B' : 'A o B';
}
