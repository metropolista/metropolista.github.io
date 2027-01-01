// Directo de MetroBus: el servicio que usa la web de Met Go, sin documentación oficial; puede cambiar sin aviso.
// Da los minutos que faltan en cada parada y, casi siempre, qué viaje hace el autobús: línea y hora de salida de la primera parada.
// Con eso se sabe cuál es en el horario y cuánto va tarde o adelantado, sin adivinar.
import { addDays, hhmm, mergeLive, tripsOf, valenciaNow } from './timetable.js';

const API = 'https://api.softoursistemas.com/metrobus/estimacion/ocupacion/';
const KEEP = 15000; // ms: varias búsquedas a la vez comparten la respuesta
const EARLY = 15; // lo más que puede ir adelantado y retrasado para creer que es ese viaje
const LATE = 60;
const WAITING = 10; // lo más tarde que puede salir de la cabecera
const LOOSE = 60; // sin saber el viaje, más allá de una hora solo es una suposición

/** El directo llama «161A» a la línea que en el horario es «161». */
export const sameLine = (live, line) => live === line || live.replace(/A$/, '') === line;

/** [{ line, dest, minutes, start, way, next }]. `start`: salida del viaje, en minutos desde las 00:00, o null si no se sabe; `way`, su sentido, 0 o 1; `next`, la próxima parada del autobús. */
export function parseBuses(data) {
  if (!Array.isArray(data)) throw new Error('Formato desconocido');
  return data.flatMap((l) => {
    const seen = new Set();
    return (Array.isArray(l?.estimations) ? l.estimations : []).flatMap((e) => {
      const minutes = Number(e?.minutesToArrival);
      if (!l.line || e?.minutesToArrival == null || !Number.isFinite(minutes) || minutes < 0) return [];
      // «…_170B_0_231_…1355_1…». Lo que trae es el viaje que hace ahora: la segunda vez que sale el mismo autobús ya es otro.
      const [, line, way, h, m] = String(e.almex?.['trip-id'] ?? '').match(/_?(\d{3}[A-Z]?)_([01])_\d+_.*?([0-2]\d)([0-5]\d)_\d/) ?? [];
      const sure = line && !seen.has(e.vehicleId) && (sameLine(l.line, line) || sameLine(line, l.line));
      seen.add(e.vehicleId);
      return [{ line: String(l.line), dest: String(l.route ?? ''), minutes, start: sure ? Number(h) * 60 + Number(m) : null, way: sure ? Number(way) : null, next: String(e.almex?.DestgtfsStopCode ?? '') }];
    });
  }).sort((a, b) => a.minutes - b.minutes);
}

const asked = new Map(); // parada: { at, p }
export function busesAt(id) {
  if (!(asked.get(id)?.at > Date.now() - KEEP)) {
    const p = (async () => {
      const r = await fetch(API + encodeURIComponent(id), { cache: 'no-store', signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return parseBuses(await r.json());
    })();
    p.catch(() => { if (asked.get(id)?.p === p) asked.delete(id); });
    asked.set(id, { at: Date.now(), p });
  }
  return asked.get(id).p;
}

/**
 * Minutos de diferencia con el horario, o null si ese autobús no es el del viaje. `due`: hora prevista en la parada; `now`, minuto actual.
 * Al acercarse al final, lo que trae de una parada es su vuelta, pero con el viaje de ida: por eso cuenta el sentido, `way`.
 * Y en una parada que ya ha dejado atrás es otra vuelta suya, aunque sea del mismo sentido: se sabe por `ids`, las paradas del viaje, y `here`, cuál es esta.
 */
export function driftOf(bus, line, start, due, now, way, ids = [], here = 0) {
  if (bus.start == null || bus.start !== start || bus.way !== way || !sameLine(bus.line, line)) return null;
  const next = ids.indexOf(bus.next);
  if (next > here + (bus.minutes <= 1 ? 1 : 0)) return null; // parado en esta, ya da la siguiente
  const by = now + bus.minutes - due;
  // En la cabecera, el que espera para salir lleva a veces el viaje de otro: si va muy tarde, mejor emparejarlo por la hora.
  if ((next === 0 || next === 1) && by > WAITING) return null;
  return by >= -EARLY && by <= LATE ? by : null;
}

/** Salidas de una parada de las que hay directo: las de viajes conocidos llevan `plannedAt`, su hora prevista en minutos desde las 00:00 de hoy. */
export async function metrobusDepartures(id) {
  const buses = await busesAt(id);
  const { date, minute } = valenciaNow();
  const found = new Map();
  for (const shift of buses.length ? minute < 240 ? [-1, 0] : [0] : []) {
    const data = await tripsOf('amb', addDays(date, shift));
    for (const [line, dest, stops, shapes, starts, limits, way] of data?.routes ?? []) {
      if (!buses.some((b) => sameLine(b.line, line))) continue;
      const ids = stops.map((n) => data.stops[n]);
      stops.forEach((n, here) => {
        if (data.stops[n] !== id || limits[here] & 1) return;
        let start = 0;
        for (let i = 0; i < starts.length; i += 2) {
          start += starts[i];
          const plannedAt = shift * 1440 + start + shapes[starts[i + 1]].slice(0, here).reduce((a, b) => a + b, 0);
          for (const b of buses) {
            const by = driftOf(b, line, start % 1440, plannedAt, minute, way, ids, here);
            if (by != null && !(Math.abs(found.get(b)?.by) <= Math.abs(by))) found.set(b, { by, line, dest: data.dest[dest], plannedAt });
          }
        }
      });
    }
  }
  return { deps: buses.flatMap((b) => {
    const f = found.get(b);
    return f ? [{ line: f.line, dest: f.dest, minutes: b.minutes, plannedAt: f.plannedAt }] : b.minutes <= LOOSE ? [{ line: b.line, dest: b.dest, minutes: b.minutes }] : [];
  }) };
}

const SOON = 10;
/** Pone el directo sobre el horario. Lo que debería estar a punto de pasar y no sale en el directo se marca con `lost`: puede que ya haya pasado. */
export function mergeBuses(planned, deps, minute, date) {
  const sure = new Map();
  for (const d of deps) {
    const p = d.plannedAt != null && planned.find((x) => !sure.has(x) && x.at === d.plannedAt && x.line === d.line && x.dest === d.dest);
    if (p) sure.set(p, d);
  }
  const used = new Set(sure.values());
  const lines = [...new Set(planned.map((p) => p.line))];
  // Donde solo se baja el directo también sale: sin salida en el horario de esa línea no se enseña.
  const rest = deps.filter((d) => !used.has(d) && lines.some((l) => sameLine(d.line, l))).map((d) => ({ ...d, line: lines.includes(d.line) ? d.line : lines.find((l) => sameLine(d.line, l)) ?? d.line }));
  const others = mergeLive(planned.filter((p) => !sure.has(p)), rest, minute, date);
  return [...others.map((p) => (!p.live && deps.length && p.at >= minute && p.at <= minute + SOON ? { ...p, lost: true } : p)),
    ...[...sure].map(([p, d]) => ({ ...p, planned: p.time, plannedAt: p.at, at: minute + d.minutes, time: hhmm(minute + d.minutes), live: true }))].sort((a, b) => a.at - b.at);
}
