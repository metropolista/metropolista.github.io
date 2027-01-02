// Combina metro, bus, MetroBus y Cercanías con todos los viajes del día (horarios/<red>/viajes-<tipo de día>.json, de scripts/horarios.py).
// Es el algoritmo RAPTOR: en cada vuelta se permite un viaje más y se guarda la hora más temprana de llegada a cada parada.
import { tripsOf, mergeLive, valenciaNow, addDays, hhmm, guesses, guessOf } from './timetable.js';
import { fetchDepartures, fetchMetroLive, LIVE_API } from './sources.js';
import { metres, walkTo } from './planner.js';
import { times } from './tiempos.js';
import { liveOf, trainsNow } from './tren.js';
import { busesAt, driftOf } from './metrobus.js';
import { isBus, optional } from './redes.js';
import { walks, gate, underground, trainChange, changeMinutes, changeCost, burden, effort, preferred } from './cambios.js';
import { tr } from './i18n.js';

const MAX_RIDES = 3;
const MAX_WALK = { metro: 1500, bus: 800, amb: 800, tren: 2000 }; // metros hasta la primera parada y desde la última
const MAX_CHANGE = 350; // metros entre paradas al cambiar
const TRAIN_CHANGE = 600; // entre un metro y un tren: la Estació del Nord tiene el metro repartido alrededor
const slack = (net) => (isBus(net) ? times.toBus : times.toMetro); // minutos de margen para subir tras un cambio

/** Viajes de ayer (de madrugada), hoy y mañana (de noche), con los minutos contados desde las 00:00 de hoy. */
async function loadRoutes(nets, date, minute) {
  const shifts = [...(minute < 240 ? [-1] : []), 0, ...(minute >= 1080 ? [1] : [])];
  const routes = new Map();
  await Promise.all(nets.flatMap((net) => shifts.map(async (shift) => {
    const day = addDays(date, shift);
    const extra = optional(net) && nets.length > 1; // Renfe publica menos días: sin ella se busca con lo demás
    const data = await tripsOf(net, day).catch((e) => { if (extra) return null; throw e; });
    if (!data) {
      if (!shift && !extra) throw new Error('Día sin horario');
      return;
    }
    for (const [line, dest, ids, shapes, starts, extra, way] of data.routes) {
      const [nums, limits] = [net === 'tren' && extra, net === 'amb' && extra]; // números de tren; paradas en las que solo se baja o se sube
      const k = `${net}|${line}|${data.dest[dest]}|${ids.map((i) => data.stops[i])}|${limits || ''}|${way ?? ''}`;
      if (!routes.has(k)) routes.set(k, { net, line, dest: data.dest[dest], stops: ids.map((i) => `${net}:${data.stops[i]}`), limits, way, trips: [] });
      const r = routes.get(k);
      const cum = shapes.map((hops) => { let t = 0; return [0, ...hops.map((h) => (t += h))]; });
      let at = shift * 1440;
      for (let i = 0; i < starts.length; i += 2) {
        at += starts[i];
        const times = cum[starts[i + 1]];
        if (at + times.at(-1) >= minute - 25 && at < minute + 390) r.trips.push({ at, times, ...(nums && { num: nums[i / 2] }), day, shift });
      }
    }
  })));
  return [...routes.values()].filter((r) => r.trips.length);
}

function network(routes, stops) {
  const byKey = new Map(stops.filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon)).map((s) => [`${s.kind}:${s.id}`, s]));
  const serving = new Map();
  routes.forEach((r) => r.stops.forEach((s, i) => {
    if (!serving.has(s)) serving.set(s, []);
    serving.get(s).push([r, i]);
  }));
  const used = [...serving.keys()].filter((k) => byKey.has(k)).map((k) => [k, byKey.get(k)]);
  const near = (place, max) => used.map(([k, s]) => [k, place.kind === s.kind && place.id === s.id ? 0 : metres(place, s), s])
    .filter(([k, m]) => m <= (max[k.split(':')[0]] ?? max)).map(([k, , s]) => [k, place.kind === s.kind && place.id === s.id ? 0 : walkTo(place, s)]);
  const around = new Map();
  const changes = (k) => {
    if (!around.has(k)) {
      const known = new Map(walks().flatMap(([a, b, w]) => [[a, b, w], [b, a, w]]).filter(([a, b]) => k === `metro:${a}` && serving.has(`metro:${b}`)).map(([, b, w]) => [`metro:${b}`, w]));
      around.set(k, byKey.has(k) ? [...near(byKey.get(k), k.startsWith('tren') ? { metro: TRAIN_CHANGE, bus: MAX_CHANGE, amb: MAX_CHANGE, tren: 0 } : k.startsWith('metro') ? { metro: MAX_CHANGE, bus: MAX_CHANGE, amb: MAX_CHANGE, tren: TRAIN_CHANGE } : MAX_CHANGE).filter(([o]) => o !== k && !known.has(o)), ...known] : []);
    }
    return around.get(k);
  };
  return { byKey, serving, near, changes };
}

const tripsAt = (net, r) => net.late?.get(r) ?? r.trips; // con los retrasos en directo, si los hay
/** Minutos para subir a `r` en la parada `k` al bajar de `prev`. Al entrar de la calle, llegar al andén ya va contado aparte. */
const margin = (r, k, walked, prev) => {
  if (walked && underground(r.net, k.slice(k.indexOf(':') + 1), r.line)) return times.toUnderground;
  if (r.net === 'tren') return walked ? (inOut(r, k) ? times.toUnderground : times.toTrain) : prev.net === 'tren' ? trainChange(k.slice(5)) : times.toTrain;
  return !walked && r.net === 'metro' && prev.net === 'metro' ? changeMinutes(k.slice(6), prev.line, r.line) : slack(r.net);
};
const inOut = (r, k) => gate(r.net, k.slice(k.indexOf(':') + 1), r.line);

/**
 * Mejor viaje para cada número de trayectos. `access` y `egress`: [parada, minutos andando]; en `access`, además, los minutos que hacen falta para subir a cada ruta si ya se está dentro.
 * `calm`: evita andar al final aunque se llegue algo más tarde. `inside`: no sale a la calle para cambiar de metro a metro. `ban`: estaciones en las que no se cambia.
 * `only`: las únicas en las que se cambia. `via`: con los mismos trenes, dónde se prefiere cambiar.
 */
export function search(net, access, egress, start, { calm = false, inside = false, ban = null, only = null, via = null } = {}) {
  // Cada etiqueta: { t: llegada, ready: hora a la que se puede subir, leg, walk, prev }
  let marked = new Map(access.map(([k, walk, board]) => [k, { t: start + walk, walk, board, prev: null, leg: null }]));
  const best = new Map([...marked].map(([k, l]) => [k, l.t]));
  const out = new Map(egress);
  let goal = Infinity;
  const plans = [];
  for (let round = 1; round <= MAX_RIDES && marked.size; round++) {
    const queue = new Map(); // ruta: primera posición desde la que mirar
    for (const k of marked.keys()) for (const [r, i] of net.serving.get(k) ?? []) if (!(queue.get(r) <= i)) queue.set(r, i);
    const reached = new Map();
    for (const [r, first] of queue) {
      let trip = null;
      let from = null;
      for (let i = first; i < r.stops.length; i++) {
        const k = r.stops[i];
        if (trip && !(r.limits?.[i] & 2)) {
          const t = trip.at + trip.times[i];
          if (t < (best.get(k) ?? Infinity) && t < goal) {
            best.set(k, t);
            reached.set(k, { t, leg: { r, trip, from: from.i, to: i }, prev: from.label, walk: 0 });
          }
        }
        const label = marked.get(k);
        if (!label || r.limits?.[i] & 1) continue;
        if (label.leg && (ban?.has(k) || (only && !only.has(k)))) continue;
        const ready = label.t + (label.leg ? margin(r, k, label.walk, label.leg.r) : 0) + (label.walk ? inOut(r, k) : 0) + (label.board?.(r, i) ?? 0);
        let next = null;
        for (const x of tripsAt(net, r)) if (x.at + x.times[i] >= ready && (!next || x.at + x.times[i] < next.at + next.times[i])) next = x;
        if (next && (!trip || next.at + next.times[i] < trip.at + trip.times[i])) { trip = next; from = { i, label }; }
      }
    }
    let end = null;
    for (const [k, l] of reached) {
      if (!out.has(k)) continue;
      const walk = out.get(k) && out.get(k) + inOut(l.leg.r, k);
      if (l.t + walk * (calm ? 1 + times.onFoot : 1) < goal) { goal = l.t + walk * (calm ? 1 + times.onFoot : 1); end = { l, walk }; }
    }
    if (end) plans.push({ ...unwind(net, end.l, via), arrive: end.l.t + end.walk, egress: end.walk });
    marked = new Map(reached);
    for (const [k, l] of reached) for (const [o, w] of net.changes(k)) {
      if (inside && k.startsWith('metro') && o.startsWith('metro')) continue;
      const walk = w + inOut(l.leg.r, k);
      const t = l.t + walk;
      if (t < (best.get(o) ?? Infinity) && t < goal) { best.set(o, t); marked.set(o, { t, walk, leg: l.leg, prev: l.prev }); }
    }
  }
  return plans;
}

const changesIn = (p, k) => p.rides.some((x, i) => i && x.r.stops[x.from] === k && p.rides[i - 1].r.stops[p.rides[i - 1].to] === k);
/** Viajes que cambian en la estación `k`; si hace falta otro cambio, en alguna de `hubs`. */
function through(net, access, egress, t, k, hubs = []) {
  const at = (...only) => search(net, access, egress, t, { calm: true, inside: true, only: new Set(only), via: k }).filter((p) => changesIn(p, k));
  const one = at(k);
  return one.length ? one : [...hubs].flatMap((h) => (h === k ? [] : at(k, h)));
}
/** Estaciones en las que se puede cambiar de un sitio a otro en metro, a la ida o a la vuelta: [{ id, name, min }], de la más rápida a la más lenta. `min`: de puerta a puerta. */
export async function changeStations(from, to, stops, { date } = valenciaNow()) {
  const best = new Map();
  let fastest = Infinity;
  for (const minute of [600, 1080]) {
    const net = await prepare(['metro'], date, minute, stops);
    const hubs = [...net.serving].filter(([, l]) => new Set(l.map(([r]) => r.line)).size > 1).map(([k]) => k);
    for (const [a, b] of [[from, to], [to, from]]) {
      const [access, egress] = [net.near(a, MAX_WALK), net.near(b, MAX_WALK)];
      const known = search(net, access, egress, minute, { calm: true });
      const twice = known.length && !known.some((p) => p.rides.length < 3);
      const other = new Set(known.flatMap((p) => p.rides.slice(1).map((x) => x.r.stops[x.from])));
      const length = (p) => p.arrive - boards(p.rides[0]) + p.access;
      fastest = Math.min(fastest, ...known.map(length));
      for (const k of hubs) for (const p of through(net, access, egress, minute, k, twice ? other : [])) best.set(k, Math.min(best.get(k) ?? Infinity, length(p)));
    }
  }
  return [...best].filter(([, min]) => min <= fastest + 12).sort((a, b) => a[1] - b[1]).map(([k, min]) => ({ id: k.slice(6), name: stops.find((s) => `metro:${s.id}` === k && s.kind === 'metro')?.name ?? k.slice(6), min }));
}

/** Trayectos en orden. Los primeros se retrasan todo lo posible para no esperar de más en los cambios. */
function unwind(net, label, via) {
  const rides = [];
  let l = label;
  for (; l.leg; l = l.prev) {
    const next = rides[0]; // entrar en la estación siguiente también es andar
    rides.unshift({ ...l.leg, walkAfter: l.walk && next ? l.walk + inOut(next.r, next.r.stops[next.from]) : 0 });
  }
  for (let i = rides.length - 2; i >= 0; i--) {
    const { r, from, to, walkAfter } = rides[i];
    const n = rides[i + 1];
    const limit = n.trip.at + n.trip.times[n.from] - margin(n.r, n.r.stops[n.from], walkAfter, r) - walkAfter;
    for (const x of tripsAt(net, r)) if (x.at + x.times[to] <= limit && x.at + x.times[from] > rides[i].trip.at + rides[i].trip.times[from]) rides[i].trip = x;
  }
  for (let i = 0; i < rides.length - 1; i++) settle(rides[i], rides[i + 1], via);
  return { rides, access: l.walk && l.walk + inOut(rides[0].r, rides[0].r.stops[rides[0].from]) };
}

/** Si dos líneas comparten la estación de antes o la de después, paran en la misma vía: 2 si además es donde se juntan o se separan. */
function sameTrack(a, i, b, j) {
  const before = i > 0 && a.stops[i - 1] === b.stops[j - 1];
  const after = i < a.stops.length - 1 && a.stops[i + 1] === b.stops[j + 1];
  return before !== after ? 2 : before ? 1 : 0;
}
/** Los mismos dos trenes, cambiando donde sea más cómodo: mejor en la misma vía que en otra, y mejor en otra que saliendo a la calle. La estación preferida, antes que ninguna. */
function settle(a, b, via) {
  if (a.r.net !== 'metro' || b.r.net !== 'metro') return;
  const price = (i, j) => { if (via && a.r.stops[i] === via) return -Infinity; const s = sameTrack(a.r, i, b.r, j); return changeCost(s > 0) - s / 10; };
  let best = a.r.stops[a.to] === b.r.stops[b.from] ? price(a.to, b.from) : Infinity;
  const [from, to] = [a.from, b.to];
  for (let i = from + 1; i < a.r.stops.length; i++) for (let j = 0; j < to; j++) {
    if (a.r.stops[i] !== b.r.stops[j] || a.trip.at + a.trip.times[i] + margin(b.r, b.r.stops[j], 0, a.r) > b.trip.at + b.trip.times[j] || price(i, j) >= best) continue;
    best = price(i, j);
    Object.assign(a, { to: i, walkAfter: 0 });
    b.from = j;
  }
}

const boards = (x) => x.trip.at + x.trip.times[x.from];
const leaves = (x) => x.trip.at + x.trip.times[x.to];

/** Retraso en directo del primer bus, o null si no hay dato que encaje. */
async function firstDelay(x, { date, minute }, net) {
  const id = x.r.stops[x.from].split(':')[1];
  const { deps } = await Promise.race([fetchDepartures({ kind: 'bus', id }), new Promise((_, no) => { setTimeout(no, 6000, new Error('Sin respuesta')); })]);
  // Las salidas de esa línea en esa parada, como en el tablero, para que las dos pantallas digan lo mismo.
  const planned = (net.serving.get(x.r.stops[x.from]) ?? []).filter(([r, i]) => r.line === x.r.line && i < r.stops.length - 1)
    .flatMap(([r, i]) => r.trips.map((t) => ({ line: r.line, dest: r.dest, at: t.at + t.times[i], time: hhmm(t.at + t.times[i]) })))
    .sort((a, b) => a.at - b.at);
  const hit = mergeLive(planned, deps.filter((d) => d.line === x.r.line), minute, date)
    .find((d) => d.live && d.plannedAt === boards(x) && d.dest === x.r.dest);
  return hit ? hit.at - hit.plannedAt : null;
}

const asked = new Map(); // estación: { p, at }. Varias búsquedas a la vez preguntan por las mismas
function metroLive(id) {
  if (!(asked.get(id)?.at > Date.now() - 15000)) asked.set(id, { at: Date.now(), p: fetchMetroLive(id) });
  return Promise.race([asked.get(id).p, new Promise((_, no) => { setTimeout(no, 6000, new Error('Sin respuesta')); })]);
}
/** La misma red con los retrasos que hay ahora en esas estaciones de metro: así cuentan también para el segundo tren. */
async function withLive(net, keys, { date, minute }, trains, buses = []) {
  const late = new Map();
  // MetroBus: cada parada dice qué viajes llegan. Un mismo autobús puede salir en varias; vale la primera.
  await Promise.all(buses.map(async (k) => {
    const live = await Promise.race([busesAt(k.slice(4)).catch(() => []), new Promise((ok) => { setTimeout(ok, 6000, []); })]);
    for (const [r, i] of live.length ? net.serving.get(k) ?? [] : []) {
      const ids = r.stops.map((s) => s.slice(4));
      late.set(r, (late.get(r) ?? r.trips).map((x) => {
        if (x.live) return x;
        const by = live.map((b) => driftOf(b, r.line, (x.at - x.shift * 1440) % 1440, x.at + x.times[i], minute, r.way, ids, i)).find((d) => d != null);
        return by == null ? x : { ...x, at: x.at + by, late: by, live: true };
      }));
    }
  }));
  const known = trains ? (await Promise.race([trainsNow().catch(() => null), new Promise((ok) => { setTimeout(ok, 6000, null); })]))?.trains : null;
  if (known) {
    for (const r of new Set([...net.serving.values()].flat().map(([r]) => r))) {
      if (r.net !== 'tren') continue;
      const ids = r.stops.map((k) => k.slice(5));
      let some = false;
      const trips = r.trips.flatMap((x) => {
        const now = liveOf(known.get(`${x.num}|${x.day}`), ids, x.at - x.shift * 1440, x.times);
        if (!now) return [x];
        some = true;
        return now.cancelled ? [] : [{ ...x, at: x.at + now.late, late: now.late, live: true, platform: now.platform }];
      });
      if (some) late.set(r, trips);
    }
  }
  const seen = new Set();
  const all = await Promise.all(keys.map((k) => metroLive(k.split(':')[1]).then((x) => [k, x.deps], () => null)));
  for (const [k, deps] of all.filter(Boolean)) {
    const planned = (net.serving.get(k) ?? []).filter(([r, i]) => i < r.stops.length - 1)
      .flatMap(([r, i]) => r.trips.map((trip) => ({ line: r.line, dest: r.dest, at: trip.at + trip.times[i], time: hhmm(trip.at + trip.times[i]), r, trip })))
      .sort((a, b) => a.at - b.at);
    for (const d of mergeLive(planned, deps, minute, date, true)) {
      if (!d.live || !d.trip || seen.has(d.trip)) continue;
      seen.add(d.trip);
      const by = d.at - d.plannedAt;
      late.set(d.r, (late.get(d.r) ?? d.r.trips).map((x) => (x === d.trip ? { ...x, at: x.at + by, late: by, live: true } : x)));
    }
  }
  return { ...net, late };
}

/* Montar la red es lo que más tarda. Se monta por medias horas y se guardan las últimas: varios favoritos piden la misma a la vez. */
const ready = new Map();
function prepare(nets, date, minute, stops) {
  const from = Math.floor(minute / 30) * 30;
  const id = [nets, date, from, stops.length, JSON.stringify(times)].join();
  if (!ready.has(id)) {
    const p = loadRoutes(nets, date, from).then((routes) => network(routes, stops));
    p.catch(() => ready.delete(id));
    ready.set(id, p);
    if (ready.size > 8) ready.delete(ready.keys().next().value);
  }
  return ready.get(id);
}

/** Mejor viaje empezando en cada parada: `from` son pares [«red:código», minutos andando]. Devuelve un Map por parada. */
export async function planByStop(place, to, stops, from, nets) {
  const best = async (access, live) => {
    const plans = await planCombined(place, to, stops, nets, { access: [access], live });
    const p = plans.sort((a, b) => effort(a) - effort(b))[0];
    return p && { ...p, leave: start(p) };
  };
  const out = new Map();
  for (const a of from) { const p = await best(a, false); if (p) out.set(a[0], p); }
  // Los retrasos en directo, solo para las que pueden interesar.
  const top = from.filter((a) => out.has(a[0])).sort((a, b) => out.get(a[0]).arrive - out.get(b[0]).arrive).slice(0, 4);
  await Promise.all(top.map(async (a) => { const p = await best(a, true); if (p) out.set(a[0], p); else out.delete(a[0]); }));
  return out;
}

/**
 * Viajes entre dos sitios con las redes indicadas. `live` aplica el retraso actual al primer trayecto.
 * Con `arriveBy` (minuto del día) busca los que salen lo más tarde posible y llegan antes de esa hora.
 * `wanted`: para otra hora, cuántos viajes distintos buscar; con `arriveBy`, también las que llegan hasta `later` minutos tarde.
 * `via`: estación de metro (su código) en la que se prefiere cambiar; esos viajes van primero, sin quitar los demás.
 * `here`: ya se está dentro de la parada `from`, a mitad de viaje: { wait: minutos que faltan para estar allí, line: línea de la que se viene o que se esperaba,
 * next: parada siguiente de la que se esperaba }. Lo que sale hacia `next` para en el mismo andén; para lo demás hay que cambiar.
 */
export async function planCombined(from, to, stops, nets = ['metro', 'bus'], { now = valenciaNow(), live = true, liveNets = ['metro', 'bus', 'amb', 'tren'], arriveBy = null, access: only = null, wanted = 0, later = 0, via = null, here = null } = {}) {
  const { date, minute } = now;
  let net = await prepare(nets, date, minute, stops);
  const guess = nets.includes('amb') ? await guesses('amb').catch(() => ({})) : {};
  const own = `${from.kind}:${from.id}`;
  const board = (r, i) => (here.line && r.net === 'tren' && from.kind === 'tren' && r.stops[i + 1] !== here.next ? trainChange(from.id) : here.line && r.net === 'metro' && from.kind === 'metro' && !(here.next && r.stops[i + 1] === here.next) ? changeMinutes(from.id, here.line, r.line) : 0);
  const access = only ?? net.near(from, MAX_WALK).map(([k, walk]) => (!here ? [k, walk] : k === own ? [k, 0, board] : [k, walk + gate(from.kind, from.id, here.line)]));
  const soonest = minute + (here?.wait ?? 0);
  const egress = net.near(to, MAX_WALK);
  const hub = via && nets.includes('metro') ? `metro:${via}` : null;
  const found = [];
  const startOf = (p) => boards(p.rides[0]) - p.access;
  /** Lo más rápido y, además, sin andar para cambiar y cambiando en otra estación: luego se queda lo que más convenga. */
  const options = (t) => {
    const fast = search(net, access, egress, t, { via: hub });
    if (!fast.length) return fast;
    const least = Math.min(...access.map(([, walk]) => walk));
    const close = access.filter(([, walk]) => walk <= least + 8);
    const calm = [...search(net, close, egress, t, { calm: true, via: hub }), ...search(net, close, egress, t, { calm: true, inside: true, via: hub })];
    const hubs = new Set([...fast, ...calm].flatMap((p) => p.rides.slice(0, -1).map((x) => x.r.stops[x.to])).filter((k) => k.startsWith('metro')));
    const all = [...fast, ...calm, ...(hubs.size ? search(net, close, egress, t, { calm: true, inside: true, ban: hubs, via: hub }) : []), ...(hub ? through(net, close, egress, t, hub, hubs) : [])];
    return arriveBy == null ? all.filter((p) => p.arrive <= fast.at(-1).arrive + 30) : all;
  };
  /** Una salida tras otra desde el minuto `t`, sin saltarse ninguna, mientras `more` lo pida. */
  const sweep = (t, more) => {
    for (let n = 0; n < 80; n++) {
      const got = options(t);
      if (!got.length || !more(got)) return;
      found.push(...got);
      t = Math.min(...got.map(startOf)) + 1;
    }
  };
  if (arriveBy == null && wanted) sweep(minute, () => new Set(found.map((p) => p.arrive)).size < wanted);
  else if (arriveBy == null) {
    found.push(...options(soonest));
    // Los trenes solo se consultan si alguno sale en los viajes.
    const trains = liveNets.includes('tren') && found.some((p) => p.rides.some((x) => x.r.net === 'tren'));
    const metro = liveNets.includes('metro') && nets.includes('metro');
    const starts = (kind) => found.flatMap((p) => p.rides.map((x) => x.r.stops[x.from])).filter((k) => k.startsWith(`${kind}:`));
    const buses = liveNets.includes('amb') ? [...new Set(starts('amb'))].slice(0, 8) : [];
    if (live && LIVE_API && (metro || trains || buses.length)) {
      const near = !metro ? [] : access.filter(([k]) => k.startsWith('metro')).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([k]) => k);
      const keys = new Set([...near, ...(metro ? starts('metro') : [])]);
      net = await withLive(net, [...keys].slice(0, 8), now, trains, buses);
      if (net.late.size) found.splice(0, found.length, ...options(soonest));
    }
  }
  else {
    for (let t = arriveBy - 5; t >= minute && new Set(found.map((p) => boards(p.rides[0]))).size < (wanted || 3); t -= 5) {
      found.push(...options(t).filter((p) => p.arrive <= arriveBy));
    }
  }
  if (arriveBy != null && wanted) {
    sweep(found.length ? Math.min(...found.map(startOf)) : minute, (got) => got.some((p) => p.arrive <= arriveBy + later));
    for (let i = found.length; i--;) if (found[i].arrive > arriveBy + later) found.splice(i, 1);
  }
  // Qué hay si se deja salir el primero, y el siguiente.
  // Con un transbordo preferido se sigue hasta tener varios por ahí: si no, se quedaría el que sale antes para esperar el mismo segundo tren.
  const enough = () => !hub || new Set(found.filter((p) => changesIn(p, hub)).map((p) => p.arrive)).size > 4;
  for (let n = 0, t; (n < 3 || (n < 15 && !enough())) && found.length && arriveBy == null && !only && !wanted; n++) {
    t = Math.max(t ?? 0, n ? Math.max(...found.map(startOf)) : Math.min(...found.map(startOf))) + 1;
    found.push(...options(t));
  }

  /** Cuánto más se tardaría si se pierde el último enlace: menos cuando sirven varias líneas o pasan a menudo. */
  const again = new Map();
  const risk = (rides, arrive) => {
    if (rides.length < 2) return 0;
    const x = rides.at(-1);
    const id = `${x.r.stops[x.from]}|${boards(x)}`;
    if (!again.has(id)) again.set(id, Math.min(...search(net, [[x.r.stops[x.from], 0]], egress, boards(x) + 1).map((p) => p.arrive)));
    return Math.max(0, Math.min(30, again.get(id) - arrive));
  };
  const name = (k) => net.byKey.get(k)?.name ?? k.split(':')[1];
  const build = async (p) => {
    let { rides, arrive, egress: walkOut } = p;
    const late = live && rides[0].r.net === 'bus' && liveNets.includes('bus') ? await firstDelay(rides[0], now, net).catch(() => null) : null;
    if (late != null) {
      const head = rides[0];
      if (boards(head) + late < minute + p.access) return null; // ya no se llega a cogerlo
      const next = rides[1];
      if (!next) arrive += late;
      else if (leaves(head) + late + head.walkAfter + margin(next.r, next.r.stops[next.from], head.walkAfter, head.r) > boards(next)) {
        // Con el retraso se pierde el enlace: se recalcula desde ahí.
        const at = head.r.stops[head.to];
        const other = search(net, [[at, slack('metro')], ...net.changes(at).map(([k, w]) => [k, w + slack('bus')])], egress, leaves(head) + late)[0];
        if (!other) return null;
        rides = [{ ...head, walkAfter: Math.max(0, other.access - slack('metro')) }, ...other.rides];
        if (other.rides[0].r.stops[other.rides[0].from] === at) rides[0].walkAfter = 0;
        ({ arrive, egress: walkOut } = other);
      }
    }
    const legs = [];
    const walk = (min, k) => { if (min) legs.push({ mode: 'walk', min, toName: k ? k.startsWith('bus') || k.startsWith('amb') ? tr`la parada ${name(k)}` : name(k).includes('Estació') ? name(k) : tr`la estación ${name(k)}` : to.name }); };
    walk(p.access, rides[0].r.stops[rides[0].from]);
    let follows = false; // el tren siguiente para en la misma vía
    rides.forEach((x, i) => {
      const dep = boards(x) + (i ? 0 : late ?? 0);
      const [a, b] = [x.r.stops[x.from], x.r.stops[x.to]];
      legs.push({
        mode: x.r.net, line: x.r.line, dest: x.r.dest, fromName: name(a), toName: name(b), fromId: a.split(':')[1], toId: b.split(':')[1], dep: dep - minute, time: hhmm(dep),
        live: !!x.trip.live || (!i && late != null), late: x.trip.late ?? (i ? 0 : late ?? 0), min: Math.max(1, leaves(x) - boards(x)), stops: x.to - x.from, same: follows, stopId: isBus(x.r.net) ? a.split(':')[1] : undefined,
        ...(x.trip.num && { num: x.trip.num }), // para saber si ese tren es accesible
        ...(x.r.net === 'amb' && { guess: guessOf(guess, x.r.line, addDays(date, Math.floor(dep / 1440))) }),
        ...(x.trip.platform?.stop === a.split(':')[1] && { platform: x.trip.platform.name }),
      });
      const next = rides[i + 1];
      if (!next) { walk(walkOut, null); return; }
      walk(x.walkAfter, next.r.stops[next.from]);
      follows = !x.walkAfter && x.r.net === 'metro' && sameTrack(x.r, x.to, next.r, next.from) > 0;
    });
    const ride = legs.filter((l) => l.mode !== 'walk');
    if (ride.some((l, i) => i && l.dep - ride[i - 1].dep - ride[i - 1].min > 60)) return null; // esperas absurdas de madrugada
    const kinds = new Set(rides.map((x) => x.r.net));
    return { kind: kinds.size > 1 ? 'mixed' : [...kinds][0], confirmed: true, legs, arrive: arrive - minute, risk: risk(rides, arrive) };
  };
  const plans = (await Promise.all(found.map(build))).filter(Boolean);
  if (arriveBy == null || !wanted) return prune(plans, via);
  // Una que llega tarde no quita de la lista a otra que llega a tiempo.
  const over = (p) => minute + p.arrive > arriveBy;
  return [...prune(plans.filter((p) => !over(p)), via), ...prune(plans, via).filter(over)];
}

/** Paradas por las que pasa un trayecto ya calculado, con su hora (ms). Si no se encuentra en el horario, solo los extremos. */
export async function rideStops(leg, stops, clockNow = new Date()) {
  const now = valenciaNow(clockNow);
  const midnight = Math.floor(clockNow.getTime() / 60000) * 60000 - now.minute * 60000;
  const [h, m] = leg.time.split(':').map(Number);
  let dep = h * 60 + m;
  dep += 1440 * Math.round((now.minute + leg.dep - dep) / 1440);
  const known = new Map(stops.filter((s) => s.kind === leg.mode).map((s) => [s.id, s]));
  const plain = (s) => String(s ?? '').normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const is = (k, id, name) => { const own = k.split(':')[1]; return id ? own === id : plain(known.get(own)?.name) === plain(name); };
  const [a, b] = [leg.fromId ?? leg.from ?? leg.stopId, leg.toId ?? leg.to];
  let best = null;
  for (const r of await loadRoutes([leg.mode], now.date, now.minute).catch(() => [])) {
    if (r.line !== leg.line) continue;
    const i = r.stops.findIndex((k) => is(k, a, leg.fromName));
    let j = i < 0 ? -1 : r.stops.findIndex((k, n) => n > i && is(k, b, leg.toName));
    if (i >= 0 && j < 0 && !b && leg.stops) j = i + leg.stops; // la EMT no da el código de la última
    if (j < 0 || j >= r.stops.length) continue;
    for (const x of r.trips) {
      const late = dep - x.at - x.times[i];
      const cost = Math.abs(late) + (r.dest === leg.dest ? 0 : 3);
      if (late >= -10 && late <= 25 && (!best || cost < best.cost)) best = { cost, r, x, i, j, late };
    }
  }
  const point = (id, name, minute) => { const s = known.get(id) ?? [...known.values()].find((x) => plain(x.name) === plain(name)); return { key: `${leg.mode}:${s?.id ?? name}`, name: s?.name ?? name, lat: s?.lat, lon: s?.lon, at: midnight + minute * 60000 }; };
  if (!best) return [point(a, leg.fromName, dep), point(b, leg.toName, dep + leg.min)];
  const { r, x, i, j, late } = best;
  return r.stops.slice(i, j + 1).map((k, n) => point(k.split(':')[1], k.split(':')[1], x.at + x.times[i + n] + late));
}

const ridesOf = (p) => p.legs.filter((l) => l.mode !== 'walk');
const start = (p) => (ridesOf(p)[0].dep ?? 0) - (p.legs[0].mode === 'walk' ? p.legs[0].min : 0);
/**
 * Quita repetidos y lo que no compensa, y ordena por hora de llegada más incomodidad (cambios.js).
 * Sobra un viaje si otro que no obliga a salir antes conviene más. También si obliga a salir algo antes, cuando ahorra bastante incomodidad.
 * Con `via`, primero los del transbordo preferido, y no los quita uno que cambie en otro sitio.
 */
export function prune(plans, via = null) {
  const kept = [];
  const mine = preferred(plans, via);
  const lines = (p) => ridesOf(p).map((l) => l.line).join();
  for (const p of [...plans].sort((a, b) => b.confirmed - a.confirmed || mine.has(b) - mine.has(a) || effort(a) - effort(b) || a.arrive - b.arrive || start(b) - start(a))) {
    const same = (k) => lines(k) === lines(p) && Math.abs((ridesOf(k)[0].dep ?? 0) - (ridesOf(p)[0].dep ?? 0)) < 3;
    const better = (k) => k.confirmed && (!mine.size || effort(k) <= effort(p)) && (start(k) >= start(p) || (start(k) >= start(p) - 10 && burden(k) <= burden(p) - 5));
    if (!kept.some((k) => same(k) || better(k))) kept.push(p);
  }
  return kept;
}
