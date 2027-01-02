// Directo de Cercanías: retrasos, vías y trenes cancelados, a través de api/tren.mjs. El horario lleva el número de cada tren, así que no hay que adivinar cuál es cuál.
import { LIVE_API } from './sources.js';
import { addDays, hhmm, tripsOf, valenciaNow } from './timetable.js';

const KEEP = 15000; // ms: varias paradas y búsquedas a la vez comparten la respuesta
let last = null; // { at, p }
/** { trains: Map de «número|día» a lo que se sabe del tren, notices, access: averías de ascensor y estaciones sin acceso (api/tren.mjs) }. Falla si no hay directo. */
export function trainsNow() {
  if (!(last?.at > Date.now() - KEEP)) {
    const p = (async () => {
      if (!LIVE_API) throw new Error('Sin directo');
      const r = await fetch(`${LIVE_API}/api/tren`, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const { trains, notices, access } = await r.json();
      return { trains: new Map(trains.map((t) => [`${t.num}|${t.date}`, t])), notices, access };
    })();
    last = { at: Date.now(), p };
    p.catch(() => { if (last?.p === p) last = null; });
  }
  return last.p;
}

/**
 * Lo que dice el directo de un viaje: { late, next, cancelled, platform }, o null si no dice nada. `next`: posición de la próxima parada en `ids`.
 * `start`: salida desde las 00:00 del día de servicio; `times`, minutos hasta cada parada. Un tren no sale antes de su hora: nunca va adelantado.
 */
export function liveOf(t, ids, start, times) {
  if (!t) return null;
  if (t.cancelled) return { cancelled: true, late: 0, next: 0 };
  const next = ids.indexOf(t.stop);
  return next < 0 ? null : { late: Math.max(0, t.at - start - times[next]), next, platform: t.platform };
}

/** Salidas de una estación de las que hay directo: [{ line, dest, plannedAt, at, cancelled, platform }], en minutos desde las 00:00 de hoy. */
export async function trainDepartures(id) {
  const { trains } = await trainsNow();
  const { date, minute } = valenciaNow();
  const deps = [];
  for (const shift of minute < 240 ? [-1, 0] : [0]) {
    const day = addDays(date, shift);
    const data = await tripsOf('tren', day);
    for (const [line, dest, stops, shapes, starts, nums] of data?.routes ?? []) {
      const ids = stops.map((n) => data.stops[n]);
      const here = ids.indexOf(id);
      if (here < 0 || here === ids.length - 1) continue;
      let start = 0;
      nums.forEach((num, k) => {
        start += starts[2 * k];
        const known = trains.get(`${num}|${day}`);
        if (!known) return;
        let t = 0;
        const times = [0, ...shapes[starts[2 * k + 1]].map((h) => (t += h))];
        const now = liveOf(known, ids, start, times);
        if (!now) return; // parado en el andén, Renfe ya da la parada siguiente: si ha salido lo dice la hora
        const plannedAt = shift * 1440 + start + times[here];
        deps.push({ line, dest: data.dest[dest], plannedAt, at: plannedAt + now.late, cancelled: now.cancelled, platform: now.platform?.stop === id ? now.platform.name : '' });
      });
    }
  }
  return { deps };
}
/** Pone el directo sobre el horario de la estación. */
export const mergeTrains = (planned, deps) => planned.map((p) => {
  const d = deps.find((x) => x.plannedAt === p.at && x.line === p.line && x.dest === p.dest);
  return d ? { ...p, planned: p.time, plannedAt: p.at, at: d.at, time: hhmm(d.at), live: true, cancelled: d.cancelled, platform: d.platform } : p;
}).sort((a, b) => a.at - b.at);
