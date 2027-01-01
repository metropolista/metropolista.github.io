// Pide trayectos al azar como los daría la app, espera a que pasen y mira en el directo si se cumplieron:
//   node scripts/cumplidos.mjs [cuántos] [minutos como mucho]
//   node scripts/cumplidos.mjs --probar   (solo comprueba las reglas, sin red)
// Comprobar un horario contra su fuente no descubre que la fuente esté mal, ni si un transbordo da tiempo de verdad. Esto sí.
// Metro, MetroBus y Cercanías. La EMT no responde desde GitHub.
// En tren y MetroBus se sigue cada viaje concreto. El directo del metro no dice qué tren es: solo si pasó uno de esa línea y destino hacia esa hora.
import { planCombined } from '../combine.js';
import { busesAt, driftOf, sameLine } from '../metrobus.js';
import { metres } from '../planner.js';
import { byRoad } from '../redes.js';
import { fetchMetroLive } from '../sources.js';
import { addDays, departuresOfDay, hhmm, json, mergeLive, setBase, tripsOf, valenciaNow } from '../timetable.js';
import { liveOf, trainsNow } from '../tren.js';

const NETS = ['metro', 'amb', 'tren'];
const NAMES = { metro: 'Metro', amb: 'MetroBus', tren: 'Cercanías' };
// De qué red a qué red va cada trayecto, para que salgan todas las mezclas. El resto del viaje lo decide la app.
const PAIRS = [['tren', 'amb'], ['metro', 'tren'], ['amb', 'metro'], ['tren', 'tren'], ['amb', 'amb'], ['metro', 'metro'], ['amb', 'tren'], ['tren', 'metro'], ['metro', 'amb'], ['amb', 'amb']];
const FAR = 1500; // metros: más cerca se va andando
const SOON = 45; // el primer transporte sale antes de estos minutos
const LONG = 120; // y se llega antes de estos
const AFTER = 30; // lo que se espera a uno que no aparece
const LATE = 5; // más minutos que estos ya es tarde
const EARLY = -3; // y más adelantado que esto, se pierde
const NEAR = 3; // última vez que se ve a estos minutos o menos de llegar: es que llegó
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/**
 * Qué fue de un viaje. `o`: lo apuntado: { dep, arr, cancelled, covered }. `dep` y `arr`, minutos de diferencia con lo que dijo la app al subir y al bajar, o null;
 * `covered`: el directo daba esa línea a esa hora, así que si no salió es que no pasó.
 */
export function legResult(o) {
  if (o.cancelled) return 'no pasó';
  if (o.dep == null) return o.covered ? 'no pasó' : 'no se sabe';
  return o.dep > LATE ? 'pasó tarde' : o.dep <= EARLY ? 'pasó antes' : 'pasó';
}
/** `legs`: viajes en orden, con `dep` y `arr` (hora prometida), `got`, lo apuntado, y `walk`, los minutos a pie hasta el siguiente. Los minutos del directo van redondeados: por uno no se pierde. */
export function tripResult(legs) {
  const results = legs.map((l) => legResult(l.got));
  const changes = legs.slice(1).map((b, i) => {
    const a = legs[i];
    if (a.got.dep == null || b.got.dep == null) return null;
    const left = b.dep + b.got.dep - (a.arr + (a.got.arr ?? a.got.guess ?? a.got.dep)) - a.walk;
    return a.got.arr == null && left >= -4 && left <= 2 ? null : left; // sin verlo llegar, por poco no se puede decir
  });
  const fails = results.includes('no pasó') || results[0] === 'pasó antes' || changes.some((x) => x != null && x < -1);
  const last = legs.at(-1).got;
  const result = fails ? 'falló' : results.includes('no se sabe') || changes.includes(null) ? 'no se sabe' : (last.arr ?? last.dep) > LATE ? 'llegó tarde' : 'se cumplió';
  return { result, results, changes };
}

function probar() {
  const leg = (dep, arr, got, walk = 0) => ({ dep, arr, walk, got });
  const ok = { dep: 0, arr: 0 };
  let bad = 0;
  for (const [what, legs, want] of [
    ['todo a su hora', [leg(0, 10, ok), leg(14, 30, ok)], 'se cumplió'],
    ['el primero tarda y se pierde el segundo', [leg(0, 10, { dep: 6, arr: 7 }), leg(14, 30, ok)], 'falló'],
    ['el segundo también va tarde y da tiempo', [leg(0, 10, { dep: 6, arr: 7 }), leg(14, 30, { dep: 7, arr: 7 })], 'llegó tarde'],
    ['andando no llega', [leg(0, 10, ok, 8), leg(14, 30, ok)], 'falló'],
    ['sin verlo llegar y por poco', [leg(0, 10, { dep: 6, arr: null, guess: 3 }), leg(14, 30, ok, 3)], 'no se sabe'],
    ['por un minuto no se pierde', [leg(0, 10, ok, 5), leg(14, 30, ok)], 'se cumplió'],
    ['cancelado', [leg(0, 10, { dep: 0, cancelled: true })], 'falló'],
    ['no aparece y el directo daba la línea', [leg(0, 10, { dep: null, covered: true })], 'falló'],
    ['no aparece y no hay directo', [leg(0, 10, { dep: null, covered: false })], 'no se sabe'],
    ['un fallo cuenta aunque de lo demás no se sepa', [leg(0, 10, { dep: null }), leg(14, 30, { dep: null, covered: true })], 'falló'],
    ['se adelanta y se pierde', [leg(0, 10, { dep: -4, arr: 0 })], 'falló'],
  ]) { const { result } = tripResult(legs); if (result !== want) { bad++; console.error('Mal:', what, result); } }
  console.log(bad ? `${bad} fallos` : 'Reglas correctas');
  return bad;
}

/** El viaje del horario que hay detrás de un tramo. Las horas, en minutos desde las 00:00 de `date`. */
async function tripOf(leg, date, minute) {
  const due = minute + leg.dep - (leg.late || 0);
  for (const shift of [0, -1, 1]) {
    const data = await tripsOf(leg.mode, addDays(date, shift));
    for (const [line, dest, stops, shapes, starts, extra, way] of data?.routes ?? []) {
      if (line !== leg.line || data.dest[dest] !== leg.dest) continue;
      const ids = stops.map((n) => data.stops[n]);
      let start = 0;
      for (let k = 0; k < starts.length; k += 2) {
        start += starts[k];
        let t = 0;
        const times = [0, ...shapes[starts[k + 1]].map((h) => (t += h))];
        for (let i = 0; i < ids.length; i++) {
          if (ids[i] !== leg.fromId || shift * 1440 + start + times[i] !== due) continue;
          const j = ids.findIndex((x, n) => n > i && x === leg.toId && Math.max(1, times[n] - times[i]) === leg.min);
          if (j > 0) return { ids, times, i, j, start, shift, way, day: addDays(date, shift), num: leg.mode === 'tren' ? extra[k / 2] : undefined };
        }
      }
    }
  }
  return null;
}

/** `n` trayectos como los daría la app ahora. Los que no salen en el horario publicado son un error de la app. */
async function choose(n, date) {
  const stops = (await Promise.all(NETS.map(async (kind) => (await json(`horarios/${kind}/paradas.json`)).filter((s) => s[2].length).map(([id, name, , lat, lon]) => ({ kind, id, name, lat, lon }))))).flat();
  // Un punto a menos de 400 m de una parada: una dirección cualquiera, no la parada exacta.
  const place = (kind) => {
    const s = pick(stops.filter((x) => x.kind === kind));
    const [r, a] = [400 * Math.sqrt(Math.random()), 2 * Math.PI * Math.random()];
    return { kind: 'place', id: 'x', name: `cerca de ${s.name}`, lat: s.lat + r * Math.cos(a) / 111200, lon: s.lon + r * Math.sin(a) / 85800 };
  };
  const trips = [];
  let none = 0;
  let lost = 0;
  const turn = Math.floor(Math.random() * PAIRS.length);
  for (let tries = 0; trips.length < n && tries < n * 15; tries++) {
    const [a, b] = PAIRS[(turn + trips.length) % PAIRS.length].map(place);
    if (metres(a, b) < FAR) continue;
    const now = valenciaNow();
    const [plan] = await planCombined(a, b, stops, NETS, { now });
    if (!plan) { none++; console.log(`Sin trayecto: de ${a.name} a ${b.name}`); continue; }
    const rides = plan.legs.filter((l) => l.mode !== 'walk');
    if (!rides.length || rides[0].dep > SOON || plan.arrive > LONG) continue;
    // Las horas se cuentan desde las 00:00 del día en que empieza la ejecución.
    const base = now.date === date ? now.minute : now.minute + 1440;
    const legs = [];
    for (const l of rides) {
      const trip = await tripOf(l, now.date, now.minute);
      if (!trip) { lost++; console.log(`::error::Tramo que no está en el horario: ${l.mode} ${l.line} a ${l.dest}, ${l.time}, de ${l.fromName} a ${l.toName}`); break; }
      if (now.date !== date) trip.shift++;
      const at = plan.legs.indexOf(l);
      const walk = plan.legs[at + 1]?.mode === 'walk' ? plan.legs[at + 1].min : 0;
      const dep = base + l.dep;
      legs.push({ net: l.mode, line: l.line, dest: l.dest, from: l.fromId, to: l.toId, fromName: l.fromName, toName: l.toName, late: l.late || 0, guess: l.guess, dep, arr: dep + l.min, walk, trip, seen: {}, lines: 0, polls: 0 });
    }
    if (legs.length === rides.length) trips.push({ from: a.name, to: b.name, asked: base, arrive: base + plan.arrive, legs });
  }
  return { trips, none, lost };
}

/** Apunta una vez lo que se ve de un tramo. `seen.from` y `seen.to`: { by, left, at }, el retraso sobre la hora prometida, lo que faltaba y cuándo se vio. */
function note(leg, side, by, left, at) { leg.seen[side] = { by, left, at }; }

async function lookTrain(leg, minute, trains) {
  if (!trains) return;
  const { ids, times, i, j, start, num, day, shift } = leg.trip;
  const mine = trains.get(`${num}|${day}`);
  leg.polls++;
  if (trains.size) leg.lines++; // el directo trae todos los trenes en marcha
  const now = liveOf(mine, ids, start, times);
  if (!now) return;
  if (now.cancelled) { leg.cancelled = true; return; }
  // Renfe da la próxima parada: mientras está delante, su retraso es el que llevará. Ya pasada, vale lo último que se vio.
  const by = now.late - leg.late;
  const left = (k) => shift * 1440 + start + times[k] + now.late - minute;
  if (now.next <= i || !leg.seen.from) note(leg, 'from', by, now.next > i ? 0 : left(i), minute);
  if (now.next > i) leg.seen.from.left = 0;
  if (now.next <= j) note(leg, 'to', by, left(j), minute);
}

async function lookBus(leg, minute) {
  const { ids, times, i, j, start, way, shift } = leg.trip;
  for (const [side, k] of [['from', i], ['to', j]]) {
    if (side === 'to' && minute < leg.dep - 5) continue;
    const buses = await busesAt(ids[k]).catch(() => null);
    if (!buses) continue;
    const due = shift * 1440 + start + times[k];
    if (side === 'from') {
      leg.polls++;
      const same = buses.filter((b) => sameLine(b.line, leg.line) && b.minutes <= 60);
      if (same.length) leg.lines++;
      // Uno de la línea que no dice qué viaje hace, hacia esa hora: puede ser este.
      if (same.some((b) => b.start == null && Math.abs(minute + b.minutes - leg.dep) <= 15)) leg.maybe = true;
    }
    // Sale, pero aún no se puede asegurar cuánto lleva: al menos no es que falte.
    if (buses.some((b) => b.start === start % 1440 && b.way === way && sameLine(b.line, leg.line))) leg.maybe = true;
    for (const b of buses) {
      const by = driftOf(b, leg.line, start % 1440, due, minute, way, ids, k);
      if (by != null) { note(leg, side, by - leg.late, b.minutes, minute); break; }
    }
  }
}

async function lookMetro(leg, minute, today) {
  const { times, i, j, start, shift } = leg.trip;
  for (const [side, id, k] of [['from', leg.from, i], ['to', leg.to, j]]) {
    if (side === 'to' && minute < leg.dep - 5) continue;
    const got = await fetchMetroLive(id).catch(() => null);
    if (!got) continue;
    const due = shift * 1440 + start + times[k];
    if (side === 'from') {
      leg.polls++;
      if (got.deps.some((d) => d.line === leg.line && d.dest === leg.dest)) leg.lines++;
    }
    // Emparejado como en la app, con el reloj de ese día.
    const now = valenciaNow();
    const own = due - (now.date === today ? 0 : 1440);
    const planned = await departuresOfDay({ kind: 'metro', id }, now.date);
    const d = mergeLive(planned ?? [], got.deps, now.minute, now.date, true).find((x) => x.live && x.plannedAt === own && x.line === leg.line && x.dest === leg.dest);
    if (d) note(leg, side, d.at - d.plannedAt - leg.late, d.at - now.minute, minute);
  }
}

/** Con lo último que se vio: si estaba a punto de llegar, pasó. */
function settle(leg) {
  const { from, to } = leg.seen;
  const came = (x) => x && x.left <= NEAR;
  // Visto llegar donde se baja, es que pasó por donde se sube.
  const dep = from && (came(from) || came(to)) ? from.by : came(to) ? to.by : null;
  leg.got = {
    dep,
    arr: came(to) ? to.by : null,
    guess: to?.by, // lo último que se anunció, aunque no se le viera llegar
    cancelled: leg.cancelled,
    // Una sola respuesta no basta. Si llegó a salir en el directo y se perdió de vista, tampoco se sabe.
    covered: !from && !to && !leg.maybe && !byRoad(leg.line) && leg.lines >= 10 && leg.lines >= leg.polls * 0.7,
  };
}
const over = (leg, minute) => leg.cancelled || (leg.seen.to ? minute > leg.arr + leg.seen.to.by + 2 : minute > (leg.seen.from ? leg.arr + leg.seen.from.by + 5 : leg.dep + AFTER));

async function main() {
  setBase('https://metropolista.github.io/');
  const [count = 10, limit = 165] = process.argv.slice(2).map(Number);
  const { date, minute: began } = valenciaNow();
  const clock = () => { const n = valenciaNow(); return n.date === date ? n.minute : n.minute + 1440; };
  if (began < 360 || began > 1320) { console.log('De noche no hay bastante servicio: no se mira.'); return 0; }
  const { trips, none, lost } = await choose(count, date);
  console.log(`${date}, ${hhmm(began)}: ${trips.length} trayectos elegidos; ${none} pares de puntos sin trayecto a esta hora`);
  const legs = trips.flatMap((t) => t.legs);
  for (let minute = clock(); minute < began + limit; minute = clock()) {
    const t0 = Date.now();
    const open = legs.filter((l) => !over(l, minute));
    if (!open.length) break;
    const active = open.filter((l) => minute >= l.dep - 15);
    const trains = active.some((l) => l.net === 'tren') ? await trainsNow().then((x) => x.trains, () => null) : null;
    // Los de metro, a la vez: sources.js junta las estaciones en una sola petición. Los de MetroBus, de uno en uno, para no cargar el servicio.
    await Promise.all(active.filter((l) => l.net === 'metro').map((l) => lookMetro(l, minute, date).catch((e) => console.log(e.message))));
    for (const l of active) if (l.net === 'tren') await lookTrain(l, minute, trains); else if (l.net === 'amb') await lookBus(l, minute).catch((e) => console.log(e.message));
    await wait(Math.max(1000, 45000 - (Date.now() - t0)));
  }
  const stopped = clock();
  legs.forEach((l) => { settle(l); if (stopped < l.dep + AFTER) l.got.covered = false; });

  const sum = {};
  const add = (k, x) => { (sum[k] ??= {})[x] = (sum[k][x] ?? 0) + 1; };
  const signed = (n) => (n == null ? '?' : n > 0 ? `+${n}` : String(n));
  for (const t of trips) {
    const r = tripResult(t.legs);
    add('Trayectos', r.result);
    console.log(`\n${r.result.toUpperCase()}: de ${t.from} a ${t.to}, pedido a las ${hhmm(t.asked)}, llegada prometida ${hhmm(t.arrive)}`);
    t.legs.forEach((l, i) => {
      add(NAMES[l.net], r.results[i]);
      console.log(`  ${NAMES[l.net]} ${l.line} a ${l.dest}${l.guess ? ` (horario de ${l.guess})` : ''}: ${l.fromName} ${hhmm(l.dep)} → ${l.toName} ${hhmm(l.arr)}: ${r.results[i]} (al subir ${signed(l.got.dep)} min, al bajar ${signed(l.got.arr)})`);
      if (i < t.legs.length - 1) { const x = r.changes[i]; add('Transbordos', x == null ? 'no se sabe' : x < -1 ? 'perdido' : 'dio tiempo'); console.log(`  transbordo: ${x == null ? 'no se sabe' : x < -1 ? `perdido por ${-x} min` : `dio tiempo, sobraron ${Math.max(0, x)} min`}`); }
    });
    // Una línea por trayecto, para juntar los de varios días.
    console.log(`DATOS ${JSON.stringify({ date, asked: t.asked, arrive: t.arrive, result: r.result, changes: r.changes, legs: t.legs.map((l, i) => ({ net: l.net, line: l.line, dest: l.dest, from: l.from, to: l.to, dep: l.dep, arr: l.arr, late: l.late, guess: l.guess || undefined, result: r.results[i], got: l.got, seen: l.seen, lines: l.lines, polls: l.polls })) })}`);
  }
  console.log('');
  for (const [k, v] of Object.entries(sum)) console.log(`${k}: ${Object.entries(v).sort((a, b) => b[1] - a[1]).map(([x, n]) => `${n} ${x}`).join(', ')}`);
  // Solo avisa de algo grande: un día suelto con retrasos es normal.
  const all = legs.map((l) => legResult(l.got)).filter((x) => x !== 'no se sabe');
  const gone = all.filter((x) => x === 'no pasó').length;
  if (all.length >= 8 && gone > all.length * 0.4) { console.log(`::error::No pasaron ${gone} de ${all.length} servicios propuestos`); return 1; }
  return lost ? 1 : 0;
}
process.exit(process.argv[2] === '--probar' ? Number(probar() > 0) : await main());
