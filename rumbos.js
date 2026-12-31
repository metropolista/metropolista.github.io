// Hacia dónde va cada tren: de los viajes del horario saca qué letreros sirven para ir de una estación a otra y cuáles no.
// Sin nada de la página, para poder comprobarlo aparte. Lo dibuja chuleta.js.
import { addDays, tripsOf, json, valenciaNow } from './timetable.js';
import { times } from './tiempos.js';
import { walks, gate, changeMinutes, changeCost } from './cambios.js';

const OFTEN = 10; // salidas al día para que un letrero cuente como habitual
const NIGHT = 20.5 * 60;
const NAME_COST = 1.5; // minutos que se aceptan de más por cada letrero menos que recordar
const SIMILAR = 12; // minutos de más con los que otro camino sigue valiendo

/** Recorridos de cada tipo de día de las dos próximas semanas: [[{ line, dest, stops, trips: [{ at, times }] }]]. */
export async function loadRuns() {
  const { days } = await json('horarios/metro/dias.json');
  const { date } = valenciaNow();
  const kinds = new Map();
  for (let i = 0; i < 14; i++) { const d = addDays(date, i); if (days[d] && !kinds.has(days[d])) kinds.set(days[d], d); }
  // Sin cobertura puede faltar algún día: se trabaja con los que haya.
  const got = (await Promise.allSettled([...kinds.values()].map((d) => tripsOf('metro', d)))).map((r) => r.value).filter(Boolean);
  if (!got.length) throw new Error('Sin horario');
  return got.map((data) => data.routes.map(([line, dest, ids, shapes, starts]) => {
    const sums = shapes.map((hops) => { let t = 0; return [0, ...hops.map((h) => (t += h))]; });
    const trips = [];
    let at = 0;
    for (let i = 0; i < starts.length; i += 2) { at += starts[i]; trips.push({ at, times: sums[starts[i + 1]] }); }
    return { line, dest: data.dest[dest], stops: ids.map((n) => data.stops[n]), trips };
  }));
}

/**
 * Letreros que se ven en `from` cuando se quiere ir a `to`. Cada uno: { line, dest, next, perDay, first, last, often, night }.
 * `good` llevan; `short` van hacia allí y acaban antes; `branch` van hacia allí y se desvían (`off`: última parada común); `away`, los demás.
 */
export function signs(runs, from, to) {
  const all = new Map();
  const paths = [];
  runs.forEach((day, d) => day.forEach((r) => {
    const i = r.stops.indexOf(from);
    if (i < 0 || i === r.stops.length - 1) return;
    const j = r.stops.indexOf(to, i);
    const k = `${r.line}|${r.dest}`;
    if (!all.has(k)) all.set(k, { line: r.line, dest: r.dest, next: r.stops[i + 1], count: runs.map(() => 0), first: Infinity, last: 0, yes: 0, no: [] });
    const s = all.get(k);
    s.count[d] += r.trips.length;
    for (const t of r.trips) { s.first = Math.min(s.first, t.at + t.times[i]); s.last = Math.max(s.last, t.at + t.times[i]); }
    if (j > 0) { s.yes += r.trips.length; paths.push(r.stops.slice(i, j + 1)); } else s.no.push([r.stops.slice(i), r.trips.length]);
  }));
  const out = { good: [], short: [], branch: [], away: [] };
  for (const s of all.values()) {
    s.perDay = Math.max(...s.count);
    s.often = s.perDay >= OFTEN;
    s.night = s.first >= NIGHT;
    const no = s.no.reduce((t, [, n]) => t + n, 0);
    if (s.yes && no) continue; // unas veces llega y otras no: ni se recomienda ni se descarta
    if (s.yes) { out.good.push(s); continue; }
    // Hasta dónde coincide con algún recorrido bueno.
    const shared = Math.min(...s.no.map(([stops]) => Math.max(0, ...paths.map((p) => { let n = 0; while (n < p.length && p[n] === stops[n]) n++; return n; }))));
    const ends = s.no.every(([stops]) => stops.length === shared);
    if (shared < 2) out.away.push(s);
    else if (ends) out.short.push(s);
    else out.branch.push({ ...s, off: s.no[0][0][shared - 1] });
  }
  for (const list of Object.values(out)) list.sort((a, b) => b.perDay - a.perDay);
  return out;
}
/** Los que hay que recordar: los habituales o, si no hay ninguno, el que más pasa. */
export const mainOf = (s) => (s.good.some((x) => x.often) ? s.good.filter((x) => x.often) : s.good.slice(0, 1));

/** Minutos andando de una estación a otra, contando salir y entrar. */
const onFoot = (legs, x) => legs[x][2] + gate('metro', legs[x - 1]?.[1] ?? legs[x][0]) + gate('metro', legs[x][0]);

/** Minutos de media de A a B pasando por esos puntos de cambio, saliendo cada cuarto de hora de 7 a 22; null si hay horas sin servicio. */
function typical(runs, legs) {
  let sum = 0;
  let n = 0;
  for (const day of runs) {
    const rides = legs.map(([a, b]) => day.flatMap((r) => {
      const i = r.stops.indexOf(a);
      const j = i < 0 ? -1 : r.stops.indexOf(b, i + 1);
      return j < 0 ? [] : r.trips.map((t) => [t.at + t.times[i], t.at + t.times[j], r.line]);
    }).sort((x, y) => x[0] - y[0]));
    if (rides.some((l) => !l.length)) continue;
    for (let m = 420; m < 1320; m += 15) {
      let t = m;
      let last;
      for (const [x, list] of rides.entries()) {
        const [id, , walk] = legs[x];
        const wait = (line) => (!x ? 0 : walk ? times.toMetro + onFoot(legs, x) : changeMinutes(id, last, line));
        let best = null;
        for (const r of list) if (r[0] >= t + wait(r[2]) && (!best || r[1] < best[1])) best = r;
        t = best?.[1] ?? Infinity;
        last = best?.[2];
      }
      if (t - m > 180) continue; // demasiado tarde o sin tren
      sum += t - m;
      n++;
    }
  }
  return n >= runs.length * 20 ? sum / n : null;
}

/**
 * Cómo ir de A a B y volver: { out: [tramo], back: [tramo] }, cada tramo { from, to, walk, signs }; el sentido que no se pueda, null.
 * Se cambia en la misma estación a la ida y a la vuelta, y entre dos opciones parecidas gana la que tiene menos letreros que recordar.
 * En los tramos que acaban en un cambio, `signs.other` son letreros que también sirven, sin cambiar (`via` null) o cambiando en `via`.
 * Con `via`, se cambia en esa estación si se puede.
 */
export function wayOf(runs, a, b, via = null) {
  const memo = (fn) => { const seen = new Map(); return (legs) => { const k = legs.join('|'); if (!seen.has(k)) seen.set(k, fn(legs)); return seen.get(k); }; };
  const time = memo((legs) => typical(runs, legs) ?? Infinity);
  const extra = memo(([x, y]) => Math.max(0, mainOf(signs(runs, x, y)).length - 1));
  const cost = (legs) => time(legs) + legs.reduce((t, [x, y]) => t + extra([x, y]), 0) * NAME_COST + legs.reduce((t, l, x) => t + (x ? changeCost(false) : 0) + (l[2] ? onFoot(legs, x) * times.onFoot : 0), 0);
  const turn = (legs) => legs.map(([x, y], i) => [y, x, legs[i + 1]?.[2] ?? 0]).reverse();

  const lines = new Map(); // estación: líneas que pasan
  const next = new Map(); // estación: a cuáles se llega sin cambiar
  for (const r of runs.flat()) {
    if (r.trips.length < OFTEN) continue;
    r.stops.forEach((s, i) => {
      if (!lines.has(s)) { lines.set(s, new Set()); next.set(s, new Set()); }
      lines.get(s).add(r.line);
      for (const x of r.stops.slice(i + 1)) next.get(s).add(x);
    });
  }
  const goes = (x, y) => !!next.get(x)?.has(y);
  const linked = (x, y) => goes(x, y) && goes(y, x);
  const hubs = [...lines].filter(([s, l]) => l.size > 1 && s !== a && s !== b).map(([s]) => s);
  const changes = [...hubs.map((s) => [s, s, 0]), ...walks().flatMap(([x, y, w]) => [[x, y, w], [y, x, w]])];
  const once = (from, to, ok) => changes.filter(([x, y]) => (x === from || ok(from, x)) && (y === to || ok(y, to)))
    .map(([x, y, w]) => [...(x === from ? [] : [[from, x, 0]]), ...(y === to ? [] : [[y, to, w]])]).filter((l) => l.length > 1 || l[0]?.[2]);
  const twice = (from, to, ok) => changes.filter(([x, y]) => (x === from && x !== y) || ok(from, x)).flatMap(([x, y, w]) => changes
    .filter(([p, q]) => ok(y, p) && ((q === to && p !== q) || ok(q, to)) && x !== p && y !== q)
    .map(([p, q, v]) => [...(x === from ? [] : [[from, x, 0]]), [y, p, w], ...(q === to ? [] : [[q, to, v]])]));
  const pick = (options, price) => {
    const mine = via ? options.filter((legs) => legs.some(([x, , w], i) => i && !w && x === via) && price(legs) < Infinity) : [];
    const best = (mine.length ? mine : options).map((legs) => [price(legs), legs]).sort((x, y) => x[0] - y[0])[0];
    return best?.[0] < Infinity ? best[1] : null;
  };

  const build = (legs, to) => legs && legs.map(([from, stop, walk = 0], n) => {
    const leg = { from, to: stop, walk, signs: signs(runs, from, stop) };
    leg.signs.other = [];
    if (n === legs.length - 1) return leg;
    // Letreros que no pasan por ese cambio, pero llevan igual: directos o cambiando en otra estación sin tardar mucho más.
    const direct = signs(runs, from, to).good;
    const max = time(legs) + SIMILAR;
    const ways = legs.length === 2 ? once(from, to, goes).filter((l) => l.length === 2 && time(l) <= max).sort((x, y) => time(x) - time(y)) : [];
    const reached = ways.map((l) => [l[0][1], signs(runs, from, l[0][1]).good]);
    const has = (list, s) => list.some((g) => g.line === s.line && g.dest === s.dest);
    for (const kind of ['short', 'branch', 'away']) {
      leg.signs[kind] = leg.signs[kind].filter((s) => {
        const via = has(direct, s) ? null : reached.find(([, good]) => has(good, s))?.[0];
        if (via === undefined) return true;
        leg.signs.other.push({ ...s, via });
        return false;
      });
    }
    return leg;
  });

  const often = (x, y) => signs(runs, x, y).good.some((s) => s.often);
  const both = (legs) => cost(legs) + cost(turn(legs));
  const same = often(a, b) && often(b, a) ? [[a, b, 0]] : pick(once(a, b, linked), both) ?? pick(twice(a, b, linked), both);
  if (same) return { out: build(same, b), back: build(turn(same), a) };
  // Hay paradas de tranvía de un solo sentido: ahí la ida y la vuelta van cada una por su lado.
  const alone = (from, to) => build(often(from, to) ? [[from, to, 0]] : pick(once(from, to, goes), cost) ?? pick(twice(from, to, goes), cost), to);
  return { out: alone(a, b), back: alone(b, a) };
}
