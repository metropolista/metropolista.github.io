import { PATTERNS, HOPS } from './network.js';
import { upcoming } from './timetable.js';
import { perMinute, times } from './tiempos.js';
import { walks, AIRPORT, gate, changeMinutes, effort } from './cambios.js';
import { fetchDepartures, fetchMetroLive, LIVE_API, fetchBusPlans } from './sources.js';

const routes = PATTERNS.map(([line, s]) => ({ line, stops: s.split(' ') }));
const MAX_WALK = 1500; // metros hasta una estación

export function metres(a, b) {
  const y = (a.lat - b.lat) * 111200;
  const x = (a.lon - b.lon) * 111200 * Math.cos(39.5 * Math.PI / 180);
  return Math.hypot(x, y);
}
export const walkMinutes = (m) => Math.ceil(m * 1.3 / perMinute()); // 1,3: la calle no va en línea recta
const RUNWAY = { lat: 39.48822, lon: -0.48132 }; // donde sitúan el aeropuerto los buscadores: hay favoritos guardados ahí
/** Minutos andando entre un sitio y una parada, sin contar entrar en la estación (`gate`), salvo en el aeropuerto. */
export function walkTo(place, stop) {
  const m = metres(place, stop);
  if (stop.kind !== 'metro' || stop.id !== AIRPORT.id) return Math.max(1, walkMinutes(m));
  return m <= AIRPORT.reach || metres(place, RUNWAY) < 100 ? times.airport : walkMinutes(m) + times.gate;
}

function rideMinutes(stops, i, j) {
  let t = 0;
  for (let k = i; k < j; k++) t += HOPS[`${stops[k]}-${stops[k + 1]}`] ?? 2;
  return t;
}

/** Trayectos sin transbordo entre dos estaciones; el más corto de cada línea. */
function rides(from, to) {
  const best = new Map();
  for (const r of routes) {
    const i = r.stops.indexOf(from);
    const j = r.stops.indexOf(to);
    if (i < 0 || j <= i) continue;
    const ride = { line: r.line, from, to, min: rideMinutes(r.stops, i, j), stops: j - i };
    if (!best.has(r.line) || best.get(r.line).min > ride.min) best.set(r.line, ride);
  }
  return [...best.values()];
}

/** ¿Un metro de esta línea y destino, que pasa por `from`, llega hasta `to`? */
function serves(line, destId, from, to) {
  return routes.some((r) => {
    if (r.line !== line) return false;
    const i = r.stops.indexOf(from);
    const j = r.stops.indexOf(to);
    const d = r.stops.indexOf(destId);
    return i >= 0 && j > i && d >= j;
  });
}

/** Secuencias de estaciones con 0, 1 o 2 cambios, de menor a mayor duración teórica. */
export function skeletons(from, to) {
  const out = [];
  const memo = new Map();
  const ride = (a, b) => {
    const k = `${a}-${b}`;
    if (!memo.has(k)) memo.set(k, rides(a, b));
    return memo.get(k);
  };
  const minOf = (rs) => Math.min(...rs.map((r) => r.min));
  const changes = (at) => [{ to: at, walk: 0 }, ...walks().flatMap(([a, b, w]) => (a === at || b === at ? [{ to: a === at ? b : a, walk: w + gate('metro', a) + gate('metro', b) }] : []))];
  const add = (legs) => out.push({ legs, est: legs.reduce((t, l) => t + (l.walk || 0) + minOf(l.rides), 0) + (legs.length - 1) * 8 });
  const direct = ride(from, to);
  if (direct.length) add([{ rides: direct }]);

  const reach = (a) => new Set(routes.flatMap((r) => { const i = r.stops.indexOf(a); return i < 0 ? [] : r.stops.slice(i + 1); }));
  const shares = (a, b) => ride(a, b).length > 0;
  const step = (a, legs, depth, walk = 0) => {
    for (const x of reach(a)) {
      if (x === to) continue;
      const first = ride(a, x);
      if (legs.length && !walk && shares(legs[0].rides[0].from, x)) continue;
      for (const c of changes(x)) {
        if (c.to === from) continue;
        const next = c.to === to ? [] : ride(c.to, to);
        // El directo puede ser solo nocturno: el cambio se ofrece igual y ya se verá cuál llega antes.
        if (next.length) add([...legs, { rides: first, walk }, { rides: next, walk: c.walk }]);
        else if (!next.length && depth < 1 && !legs.length) step(c.to, [{ rides: first }], depth + 1, c.walk);
      }
    }
  };
  if (from !== to) step(from, [], 0);
  out.sort((a, b) => a.est - b.est || a.legs.length - b.legs.length);
  // Una sola opción por conjunto de líneas; evita proponer el mismo cambio en cada estación compartida.
  const seen = new Set();
  return out.filter((s) => {
    if (s.est > out[0].est * 1.5 + 10) return false; // rodeos
    const k = s.legs.map((l) => l.rides.map((r) => r.line).sort().join('')).join('>');
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/** Encaja una combinación con las próximas salidas. Sin salida publicada, la hora queda sin confirmar. */
async function schedule(skeleton, ready, getDeps, idOf) {
  const legs = [];
  let t = ready;
  let confirmed = true;
  for (const [i, l] of skeleton.legs.entries()) {
    const { from, to } = l.rides[0];
    if (l.walk) legs.push({ mode: 'walk', min: l.walk, from: skeleton.legs[i - 1].rides[0].to, to: from });
    const last = legs.at(-1)?.line?.split('/')[0];
    const wait = (line) => (i ? l.walk ? times.toMetro : changeMinutes(from, last, line) : 0) + (l.walk || 0);
    const { deps, full } = confirmed ? await getDeps(from).catch(() => ({ deps: [] })) : { deps: [] };
    let pick;
    for (const d of deps) {
      if (d.minutes < t + wait(d.line)) continue;
      const r = l.rides.find((x) => x.line === d.line && serves(d.line, idOf(d.dest), from, to));
      if (r && (!pick || d.minutes + r.min < pick.dep + pick.ride.min)) pick = { dep: d.minutes, ride: r, dest: d.dest, time: d.time, live: d.live, late: d.late };
    }
    if (pick) {
      legs.push({ mode: 'metro', line: pick.ride.line, dest: pick.dest, from, to, dep: pick.dep, time: pick.time, live: pick.live, late: pick.late, min: pick.ride.min, stops: pick.ride.stops });
      t = pick.dep + pick.ride.min;
    } else {
      if (full) return null; // con el horario completo, es que ya no hay servicio
      confirmed = false;
      const r = [...l.rides].sort((a, b) => a.min - b.min)[0];
      legs.push({ mode: 'metro', line: l.rides.map((x) => x.line).join('/'), from, to, min: r.min, stops: r.stops });
      t += wait(r.line) + r.min;
    }
  }
  return { legs, arrive: t, confirmed };
}

export function nearStations(place, stops) {
  if (place.kind === 'metro') {
    const across = walks().filter((w) => w.includes(place.id)).map(([a, b, w]) => ({ id: a === place.id ? b : a, walk: w }));
    return [{ id: place.id, walk: 0 }, ...across];
  }
  return stops.filter((s) => s.kind === 'metro')
    .map((s) => ({ s, id: s.id, m: metres(place, s) }))
    .filter((s) => s.m <= MAX_WALK)
    .sort((a, b) => a.m - b.m).slice(0, 3)
    .map((s) => ({ id: s.id, walk: walkTo(place, s.s) }));
}

/** Solo con las salidas de cada estación. Es el recurso para cuando no hay horario de todos los viajes; lo normal es `planCombined`. */
export async function planMetro(from, to, stops) {
  const byName = new Map(stops.filter((s) => s.kind === 'metro').map((s) => [s.name, s.id]));
  const cache = new Map();
  const getDeps = (id) => {
    if (!cache.has(id)) cache.set(id, (LIVE_API ? fetchMetroLive(id).then((r) => r.deps, () => []) : Promise.resolve([]))
      .then((live) => upcoming(id, live)).catch(() => null)
      .then((deps) => (deps ? { deps, full: true } : fetchDepartures({ kind: 'metro', id }, Infinity).then((r) => ({ deps: r.deps, full: false })))));
    return cache.get(id);
  };
  const jobs = [];
  for (const a of nearStations(from, stops)) {
    for (const b of nearStations(to, stops)) {
      if (a.id === b.id) continue;
      for (const s of skeletons(a.id, b.id).slice(0, 8)) {
        jobs.push(schedule(s, a.walk, getDeps, (n) => byName.get(n)).then((p) => {
          if (!p) return null;
          if (a.walk) p.legs.unshift({ mode: 'walk', min: a.walk, from: null, to: a.id });
          if (b.walk) p.legs.push({ mode: 'walk', min: b.walk, from: b.id, to: null });
          return { ...p, arrive: p.arrive + b.walk, kind: 'metro' };
        }));
      }
    }
  }
  const plans = (await Promise.all(jobs)).filter(Boolean);
  const rides = (p) => p.legs.filter((l) => l.mode === 'metro').length;
  plans.sort((a, b) => b.confirmed - a.confirmed || effort(a) - effort(b));
  const kept = [];
  for (const p of plans) {
    // Fuera lo que llega más tarde sin ahorrar cambios.
    if (!kept.some((k) => effort(k) <= effort(p) && rides(k) <= rides(p))) kept.push(p);
  }
  return kept.slice(0, 3);
}

export const planBus = (from, to) => fetchBusPlans(from, to);
