// Combina metro y bus con todos los viajes del día (horarios/<red>/viajes-<tipo de día>.json, de scripts/horarios.py).
// Es el algoritmo RAPTOR: en cada vuelta se permite un viaje más y se guarda la hora más temprana de llegada a cada parada.
import { tripsOf, mergeLive, valenciaNow, addDays, hhmm } from './timetable.js';
import { fetchDepartures, fetchMetroLive, LIVE_API } from './sources.js';
import { metres, walkMinutes } from './planner.js';
import { tr } from './i18n.js';

const MAX_RIDES = 3;
const MAX_WALK = { metro: 1500, bus: 800 }; // metros hasta la primera parada y desde la última
const MAX_CHANGE = 350; // metros entre paradas al cambiar
const slack = { metro: 3, bus: 2 }; // minutos de margen para subir tras un cambio

/** Viajes de ayer (de madrugada), hoy y mañana (de noche), con los minutos contados desde las 00:00 de hoy. */
async function loadRoutes(nets, date, minute) {
  const shifts = [...(minute < 240 ? [-1] : []), 0, ...(minute >= 1080 ? [1] : [])];
  const routes = new Map();
  await Promise.all(nets.flatMap((net) => shifts.map(async (shift) => {
    const data = await tripsOf(net, addDays(date, shift));
    if (!data) {
      if (!shift) throw new Error('Día sin horario');
      return;
    }
    for (const [line, dest, ids, shapes, starts] of data.routes) {
      const k = `${net}|${line}|${data.dest[dest]}|${ids.map((i) => data.stops[i])}`;
      if (!routes.has(k)) routes.set(k, { net, line, dest: data.dest[dest], stops: ids.map((i) => `${net}:${data.stops[i]}`), trips: [] });
      const r = routes.get(k);
      const cum = shapes.map((hops) => { let t = 0; return [0, ...hops.map((h) => (t += h))]; });
      let at = shift * 1440;
      for (let i = 0; i < starts.length; i += 2) {
        at += starts[i];
        const times = cum[starts[i + 1]];
        if (at + times.at(-1) >= minute - 25 && at < minute + 390) r.trips.push({ at, times });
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
  const near = (place, max) => used.map(([k, s]) => [k, place.kind === s.kind && place.id === s.id ? 0 : metres(place, s)])
    .filter(([k, m]) => m <= (max[k.split(':')[0]] ?? max)).map(([k, m]) => [k, m && Math.max(1, walkMinutes(m))]);
  const around = new Map();
  const changes = (k) => {
    if (!around.has(k)) around.set(k, byKey.has(k) ? near(byKey.get(k), MAX_CHANGE).filter(([o]) => o !== k) : []);
    return around.get(k);
  };
  return { byKey, serving, near, changes };
}

/** Mejor viaje para cada número de trayectos. `access` y `egress`: [parada, minutos andando]. */
export function search(net, access, egress, start) {
  // Cada etiqueta: { t: llegada, ready: hora a la que se puede subir, leg, walk, prev }
  let marked = new Map(access.map(([k, walk]) => [k, { t: start + walk, walk, prev: null, leg: null }]));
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
        if (trip) {
          const t = trip.at + trip.times[i];
          if (t < (best.get(k) ?? Infinity) && t < goal) {
            best.set(k, t);
            reached.set(k, { t, leg: { r, trip, from: from.i, to: i }, prev: from.label, walk: 0 });
          }
        }
        const label = marked.get(k);
        if (!label) continue;
        const ready = label.t + (label.leg ? slack[r.net] : 0);
        let next = null;
        for (const x of r.trips) if (x.at + x.times[i] >= ready && (!next || x.at + x.times[i] < next.at + next.times[i])) next = x;
        if (next && (!trip || next.at + next.times[i] < trip.at + trip.times[i])) { trip = next; from = { i, label }; }
      }
    }
    let end = null;
    for (const [k, l] of reached) if (out.has(k) && l.t + out.get(k) < goal) { goal = l.t + out.get(k); end = { l, walk: out.get(k) }; }
    if (end) plans.push({ ...unwind(end.l), arrive: goal, egress: end.walk });
    marked = new Map(reached);
    for (const [k, l] of reached) for (const [o, walk] of net.changes(k)) {
      const t = l.t + walk;
      if (t < (best.get(o) ?? Infinity) && t < goal) { best.set(o, t); marked.set(o, { t, walk, leg: l.leg, prev: l.prev }); }
    }
  }
  return plans;
}

/** Trayectos en orden. Los primeros se retrasan todo lo posible para no esperar de más en los cambios. */
function unwind(label) {
  const rides = [];
  let l = label;
  for (; l.leg; l = l.prev) rides.unshift({ ...l.leg, walkAfter: l.walk });
  for (let i = rides.length - 2; i >= 0; i--) {
    const { r, from, to, walkAfter } = rides[i];
    const n = rides[i + 1];
    const limit = n.trip.at + n.trip.times[n.from] - slack[n.r.net] - walkAfter;
    for (const x of r.trips) if (x.at + x.times[to] <= limit && x.at + x.times[from] > rides[i].trip.at + rides[i].trip.times[from]) rides[i].trip = x;
  }
  return { rides, access: l.walk };
}

const boards = (x) => x.trip.at + x.trip.times[x.from];
const leaves = (x) => x.trip.at + x.trip.times[x.to];

/** Retraso en directo del primer trayecto, o null si no hay dato que encaje. */
async function firstDelay(x, { date, minute }, net) {
  const id = x.r.stops[x.from].split(':')[1];
  if (x.r.net === 'metro' && !LIVE_API) return null;
  const asked = x.r.net === 'metro' ? fetchMetroLive(id) : fetchDepartures({ kind: 'bus', id });
  const { deps } = await Promise.race([asked, new Promise((_, no) => { setTimeout(no, 6000, new Error('Sin respuesta')); })]);
  // Las salidas de esa línea en esa parada, como en el tablero, para que las dos pantallas digan lo mismo.
  const planned = (net.serving.get(x.r.stops[x.from]) ?? []).filter(([r, i]) => r.line === x.r.line && i < r.stops.length - 1)
    .flatMap(([r, i]) => r.trips.map((t) => ({ line: r.line, dest: r.dest, at: t.at + t.times[i], time: hhmm(t.at + t.times[i]) })))
    .sort((a, b) => a.at - b.at);
  const hit = mergeLive(planned, deps.filter((d) => d.line === x.r.line), minute, date, x.r.net === 'metro')
    .find((d) => d.live && d.plannedAt === boards(x) && d.dest === x.r.dest);
  return hit ? hit.at - hit.plannedAt : null;
}

/* Montar la red es lo que más tarda. Se monta por medias horas y se guardan las últimas: varios favoritos piden la misma a la vez. */
const ready = new Map();
function prepare(nets, date, minute, stops) {
  const from = Math.floor(minute / 30) * 30;
  const id = [nets, date, from, stops.length].join();
  if (!ready.has(id)) {
    const p = loadRoutes(nets, date, from).then((routes) => network(routes, stops));
    p.catch(() => ready.delete(id));
    ready.set(id, p);
    if (ready.size > 6) ready.delete(ready.keys().next().value);
  }
  return ready.get(id);
}

/** Mejor viaje empezando en cada parada: `from` son pares [«red:código», minutos andando]. Devuelve un Map por parada. */
export async function planByStop(place, to, stops, from) {
  const best = async (access, live) => {
    const plans = await planCombined(place, to, stops, undefined, { access: [access], live });
    const p = plans.sort((a, b) => a.arrive - b.arrive)[0];
    return p && { ...p, leave: p.legs.find((l) => l.mode !== 'walk').dep - access[1] };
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
 */
export async function planCombined(from, to, stops, nets = ['metro', 'bus'], { now = valenciaNow(), live = true, liveNets = ['metro', 'bus'], arriveBy = null, access: only = null, wanted = 0, later = 0 } = {}) {
  const { date, minute } = now;
  const net = await prepare(nets, date, minute, stops);
  const access = only ?? net.near(from, MAX_WALK);
  const egress = net.near(to, MAX_WALK);
  const found = [];
  const startOf = (p) => boards(p.rides[0]) - p.access;
  /** Una salida tras otra desde el minuto `t`, sin saltarse ninguna, mientras `more` lo pida. */
  const sweep = (t, more) => {
    for (let n = 0; n < 80; n++) {
      const got = search(net, access, egress, t);
      if (!got.length || !more(got)) return;
      found.push(...got);
      t = Math.min(...got.map(startOf)) + 1;
    }
  };
  if (arriveBy == null && wanted) sweep(minute, () => new Set(found.map((p) => p.arrive)).size < wanted);
  else if (arriveBy == null) found.push(...search(net, access, egress, minute));
  else {
    for (let t = arriveBy - 5; t >= minute && new Set(found.map((p) => boards(p.rides[0]))).size < (wanted || 3); t -= 5) {
      found.push(...search(net, access, egress, t).filter((p) => p.arrive <= arriveBy));
    }
  }
  if (arriveBy != null && wanted) {
    sweep(found.length ? Math.min(...found.map(startOf)) : minute, (got) => got.some((p) => p.arrive <= arriveBy + later));
    for (let i = found.length; i--;) if (found[i].arrive > arriveBy + later) found.splice(i, 1);
  }
  // Segunda pasada: qué hay si se deja salir el primero.
  if (found.length && arriveBy == null && !only && !wanted) found.push(...search(net, access, egress, Math.min(...found.map((p) => boards(p.rides[0]) - p.access)) + 1));

  const name = (k) => net.byKey.get(k)?.name ?? k.split(':')[1];
  const build = async (p) => {
    let { rides, arrive, egress: walkOut } = p;
    const late = live && liveNets.includes(rides[0].r.net) ? await firstDelay(rides[0], now, net).catch(() => null) : null;
    if (late != null) {
      const head = rides[0];
      if (boards(head) + late < minute + p.access) return null; // ya no se llega a cogerlo
      const next = rides[1];
      if (!next) arrive += late;
      else if (leaves(head) + late + head.walkAfter + slack[next.r.net] > boards(next)) {
        // Con el retraso se pierde el enlace: se recalcula desde ahí.
        const at = head.r.stops[head.to];
        const again = search(net, [[at, slack.metro], ...net.changes(at).map(([k, w]) => [k, w + slack.bus])], egress, leaves(head) + late)[0];
        if (!again) return null;
        rides = [{ ...head, walkAfter: Math.max(0, again.access - slack.metro) }, ...again.rides];
        if (again.rides[0].r.stops[again.rides[0].from] === at) rides[0].walkAfter = 0;
        ({ arrive, egress: walkOut } = again);
      }
    }
    const legs = [];
    const walk = (min, k) => { if (min) legs.push({ mode: 'walk', min, toName: k ? k.startsWith('bus') ? tr`la parada ${name(k)}` : tr`la estación ${name(k)}` : to.name }); };
    walk(p.access, rides[0].r.stops[rides[0].from]);
    rides.forEach((x, i) => {
      const dep = boards(x) + (i ? 0 : late ?? 0);
      const [a, b] = [x.r.stops[x.from], x.r.stops[x.to]];
      legs.push({
        mode: x.r.net, line: x.r.line, dest: x.r.dest, fromName: name(a), toName: name(b), fromId: a.split(':')[1], toId: b.split(':')[1], dep: dep - minute, time: hhmm(dep),
        live: !i && late != null, late: i ? 0 : late ?? 0, min: Math.max(1, leaves(x) - boards(x)), stops: x.to - x.from, stopId: x.r.net === 'bus' ? a.split(':')[1] : undefined,
      });
      walk(i < rides.length - 1 ? x.walkAfter : walkOut, i < rides.length - 1 ? rides[i + 1].r.stops[rides[i + 1].from] : null);
    });
    const ride = legs.filter((l) => l.mode !== 'walk');
    if (ride.some((l, i) => i && l.dep - ride[i - 1].dep - ride[i - 1].min > 60)) return null; // esperas absurdas de madrugada
    const kinds = new Set(rides.map((x) => x.r.net));
    return { kind: kinds.size > 1 ? 'mixed' : [...kinds][0], confirmed: true, legs, arrive: arrive - minute };
  };
  const plans = (await Promise.all(found.map(build))).filter(Boolean);
  if (arriveBy == null || !wanted) return prune(plans);
  // Una que llega tarde no quita de la lista a otra que llega a tiempo.
  const over = (p) => minute + p.arrive > arriveBy;
  return [...prune(plans.filter((p) => !over(p))), ...prune(plans).filter(over)];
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
/** Quita repetidos y lo que no compensa: un cambio más debe ahorrar al menos 4 minutos. */
export function prune(plans) {
  const kept = [];
  for (const p of [...plans].sort((a, b) => b.confirmed - a.confirmed || a.arrive - b.arrive || ridesOf(a).length - ridesOf(b).length || start(b) - start(a))) {
    const n = ridesOf(p).length;
    const dep = ridesOf(p)[0].dep ?? 0;
    const same = (k) => ridesOf(k).map((l) => l.line).join() === ridesOf(p).map((l) => l.line).join() && Math.abs((ridesOf(k)[0].dep ?? 0) - dep) < 3;
    if (kept.some((k) => same(k) || (k.confirmed && ridesOf(k).length <= n && k.arrive <= p.arrive && (ridesOf(k)[0].dep ?? 0) >= dep))) continue;
    if (plans.some((k) => k !== p && k.confirmed && ridesOf(k).length < n && k.arrive < p.arrive + 4 && (ridesOf(k)[0].dep ?? 0) >= dep - 3)) continue;
    kept.push(p);
  }
  return kept;
}
