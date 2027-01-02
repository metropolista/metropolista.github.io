// Contrasta con el horario el directo de una red, o comprueba que responde un servicio de la app publicada:
//   node scripts/directo.mjs metro | tren | amb | emt | bicis | mapa | servidor | conector
// Pide lo mismo que la app y con su código. Termina con DOWN (contraste.py) si no responde y con 1 si lo que dice no cuadra.
// Solo avisa de errores grandes: un tren tarde es normal; que la mitad no encaje con el horario, no. De noche puede no haber qué comparar.
// La EMT no responde desde GitHub: esa se pasa desde otro sitio.
import { bikesNear } from '../bicis.js';
import { metrobusDepartures, sameLine, busesAt } from '../metrobus.js';
import { fetchDepartures, fetchMetroLive, LIVE_API } from '../sources.js';
import { addDays, departuresOfDay, destinationsOf, json, mergeLive, setBase, tripsOf, valenciaNow } from '../timetable.js';
import { liveOf, trainsNow } from '../tren.js';

const DOWN = 75;
const APP = 'https://metropolista.github.io/';
setBase(APP);
class Wrong extends Error {}
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const again = async (fn) => { for (const ms of [3000, 10000, 0]) try { return await fn(); } catch (e) { if (!ms || e instanceof Wrong) throw e; await wait(ms); } };
/** De pocas en pocas, para no cargar el servicio. Lo que falla sale como null. */
async function each(list, fn, together = 4) {
  const out = [];
  const queue = [...list.entries()];
  await Promise.all(Array.from({ length: together }, async () => { for (let x; (x = queue.shift());) out[x[0]] = await fn(x[1]).catch(() => null); }));
  return out;
}
const get = async (url, options = {}) => fetch(url, { signal: AbortSignal.timeout(15000), ...options });
const pct = (a, b) => `${a} de ${b}`;

/**
 * `gaps`: minutos de diferencia con el horario de cada llegada reconocida; `loose`: llegadas que no están en él.
 * Por debajo de 15 no dice nada.
 */
function judge(name, gaps, loose) {
  const n = gaps.length + loose;
  const wild = gaps.filter((g) => Math.abs(g) > 20).length;
  console.log(`${name}: ${n} llegadas; ${loose} sin encajar en el horario y ${wild} a más de 20 min de su hora`);
  if (n < 15) return;
  if (loose > n * 0.4) throw new Wrong(`${name}: ${pct(loose, n)} llegadas no encajan con el horario`);
  if (gaps.length >= 15 && wild > gaps.length * 0.25) throw new Wrong(`${name}: ${pct(wild, gaps.length)} llegadas a más de 20 min de su hora`);
}
/** Llegadas sueltas de metro o de la EMT, emparejadas como en la app. */
async function board(name, stops, ask, sameDest) {
  const { date, minute } = valenciaNow();
  const gaps = [];
  let loose = 0;
  let due = 0;
  let empty = 0;
  const got = await each(stops, (s) => again(() => ask(s.id)));
  if (got.filter(Boolean).length < stops.length / 2) throw new Error(`${name}: solo responden ${pct(got.filter(Boolean).length, stops.length)} paradas`);
  await Promise.all(stops.map(async (s, i) => {
    if (!got[i]) return;
    const planned = await departuresOfDay(s, date);
    if (planned?.filter((d) => d.at >= minute && d.at < minute + 20).length >= 2) { due++; if (!got[i].deps.length) empty++; }
    for (const d of mergeLive(planned ?? [], got[i].deps.filter((d) => d.minutes <= 45), minute, date, sameDest).filter((d) => d.live)) {
      if (d.plannedAt == null) loose++; else gaps.push(d.at - d.plannedAt);
    }
  }));
  if (sameDest) { // un destino que esa línea no tiene: la app lo enseña aparte y el tren sale dos veces
    const known = new Set();
    for (const s of await json(`horarios/${stops[0].kind}/paradas.json`)) if (s[2].length) for (const d of await destinationsOf({ kind: stops[0].kind, id: s[0] })) known.add(`${d.line} a ${d.dest}`);
    const odd = new Map();
    for (const g of got) for (const k of new Set((g?.deps ?? []).map((d) => `${d.line} a ${d.dest}`))) if (!known.has(k)) odd.set(k, (odd.get(k) ?? 0) + 1);
    for (const [k, n] of odd) console.log(`::warning::${name}: el directo anuncia «${k}» en ${n} paradas, y el horario no tiene ese destino`);
  }
  console.log(`${name}: ${pct(empty, due)} paradas con servicio, sin nada en el directo`);
  if (due >= 8 && empty > due / 2) throw new Wrong(`${name}: el directo sale vacío en ${pct(empty, due)} paradas con servicio`);
  judge(name, gaps, loose);
}
/** `n` paradas repartidas por todo el listado. */
const spread = async (kind, n) => {
  const all = (await json(`horarios/${kind}/paradas.json`)).filter((s) => s[2].length);
  return Array.from({ length: n }, (_, i) => ({ kind, id: all[Math.floor((i * all.length) / n)][0] }));
};

const CHECKS = {
  metro: async () => board('Metro', await spread('metro', 24), fetchMetroLive, true),
  emt: async () => board('EMT', await spread('bus', 30), (id) => fetchDepartures({ kind: 'bus', id }), false),

  async tren() {
    const { trains, notices, access } = await again(trainsNow);
    if (!notices) throw new Wrong('Cercanías: los avisos han cambiado de formato');
    if (!access) throw new Wrong('Cercanías: no se pueden leer las averías de ascensor');
    const { date, minute } = valenciaNow();
    const known = new Map(); // tren: [paradas, salida, minutos]
    let running = 0;
    for (const shift of [-1, 0]) {
      const day = addDays(date, shift);
      const data = await tripsOf('tren', day);
      for (const [line, , stops, shapes, starts, nums] of data?.routes ?? []) {
        let start = 0;
        nums.forEach((num, k) => {
          start += starts[2 * k];
          let t = 0;
          const times = [0, ...shapes[starts[2 * k + 1]].map((h) => (t += h))];
          known.set(`${num}|${day}`, [stops.map((n) => data.stops[n]), start, times]);
          const at = minute - shift * 1440 - start;
          if (at > 5 && at < t - 5 && !line.endsWith(' bus')) running++;
        });
      }
    }
    const gaps = [];
    let loose = 0;
    for (const [k, t] of trains) {
      const run = known.get(k);
      const now = run && liveOf(t, ...run);
      if (!now) loose++; else if (!now.cancelled) gaps.push(now.late);
    }
    console.log(`Cercanías: ${running} trenes en marcha según el horario y ${trains.size} en el directo`);
    if (running >= 8 && trains.size < running * 0.3) throw new Wrong(`Cercanías: el directo da ${trains.size} trenes y deberían circular ${running}`);
    judge('Cercanías', gaps, loose);
  },

  /** Una parada por línea, y otra de las últimas de cada recorrido, que es donde el directo confunde la ida con la vuelta. */
  async amb() {
    const { date, minute } = valenciaNow();
    const all = await json('horarios/amb/paradas.json');
    const data = await tripsOf('amb', date);
    if (!data) throw new Wrong('MetroBus: hoy no tiene horario');
    const left = new Set(all.flatMap((s) => s[2]));
    const ids = new Set();
    while (left.size) {
      const best = all.reduce((a, b) => (b[2].filter((l) => left.has(l)).length > a[2].filter((l) => left.has(l)).length ? b : a));
      ids.add(best[0]);
      best[2].forEach((l) => left.delete(l));
    }
    const ends = new Map();
    for (const [line, , stops, , , limits] of data.routes) {
      const i = limits.findLastIndex((x, n) => !(x & 1) && n < stops.length - 1);
      if (i > 0 && !ends.has(line)) ends.set(line, data.stops[stops[i]]);
    }
    for (const id of ends.values()) ids.add(id);
    const list = [...ids];
    const got = await each(list, (id) => again(async () => ({ deps: (await metrobusDepartures(id)).deps, seen: await busesAt(id) })));
    if (got.filter(Boolean).length < list.length / 2) throw new Error(`MetroBus: solo responden ${pct(got.filter(Boolean).length, list.length)} paradas`);
    const gaps = [];
    const live = new Set();
    for (const x of got) {
      for (const b of x?.seen ?? []) live.add(b.line);
      for (const d of x?.deps ?? []) if (d.plannedAt != null) gaps.push(minute + d.minutes - d.plannedAt);
    }
    const lines = [...new Set(data.routes.map((r) => r[0]))];
    const missing = [...live].filter((l) => !lines.some((x) => sameLine(l, x))).sort();
    console.log(`MetroBus: ${list.length} paradas; circulan ${live.size} líneas${missing.length ? ` y de estas no hay horario hoy: ${missing.join(', ')}` : ''}`);
    if (missing.length > 3) throw new Wrong(`MetroBus: circulan ${missing.length} líneas sin horario: ${missing.join(', ')}`);
    judge('MetroBus', gaps, 0);
  },

  async bicis() {
    const near = await again(() => bikesNear({ lat: 39.4698, lon: -0.3770 })); // plaza del Ayuntamiento
    console.log(`Valenbisi: ${near.length} estaciones junto al Ayuntamiento, actualizadas ${near[0]?.updated}`);
    if (!near.length) throw new Wrong('Valenbisi: ninguna estación en el centro');
  },

  async mapa() {
    const r = await again(() => get('https://tiles.openfreemap.org/styles/positron'));
    if (!r.ok) throw new Error(`OpenFreeMap: HTTP ${r.status}`);
    console.log('Fondo del mapa: responde');
  },

  async servidor() {
    for (const lang of ['es', 'ca', 'en']) {
      const r = await again(async () => { const x = await get(`${LIVE_API}/api/avisos?lang=${lang}`); if (!x.ok) throw new Error(`Avisos: HTTP ${x.status}`); return x.json(); });
      if (!Array.isArray(r.alerts)) throw new Wrong('Avisos: formato desconocido');
      if (!r.lifts || !r.news) throw new Error(`Avisos (${lang}): faltan ${r.lifts ? 'las noticias' : 'los ascensores'}`);
    }
    // El buzón solo admite envíos: se mira que está, sin mandar nada.
    const r = await again(() => get(`${LIVE_API}/api/comentarios`));
    if (r.status !== 405) throw new Wrong(`Buzón: HTTP ${r.status}`);
    console.log('Avisos y buzón: responden');
  },

  async conector() {
    for (const [name, args] of [
      ['buscar_parada', { lugar: 'Colón' }],
      ['proximas_salidas', { parada: 'Colón' }],
      ['proximas_salidas', { parada: 'tren:65000' }],
      ['proximas_salidas', { parada: 'amb:1319' }],
      ['planificar_trayecto', { origen: 'Patraix', destino: 'Calle Colón 27' }],
      ['planificar_trayecto', { origen: 'Patraix', destino: 'Sagunt' }],
    ]) {
      const { result, error } = await again(async () => {
        const r = await get(`${LIVE_API}/api/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) });
        if (!r.ok) throw new Error(`Conector: HTTP ${r.status}`);
        return r.json();
      });
      if (error || result.isError) throw new Wrong(`Conector, ${name} ${JSON.stringify(args)}: ${error?.message ?? result.content[0].text}`);
    }
    console.log('Conector: responde');
  },
};

const check = CHECKS[process.argv[2]];
if (!check) { console.error(`Elige: ${Object.keys(CHECKS).join(', ')}`); process.exit(2); }
try { await check(); } catch (e) {
  console.log(e instanceof Wrong ? `::error::${e.message}` : e.message);
  process.exit(e instanceof Wrong ? 1 : DOWN);
}
process.exit(0);
