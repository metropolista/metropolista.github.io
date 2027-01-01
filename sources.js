import { json } from './timetable.js';
import { KINDS, optional, visible } from './redes.js';

const GEO = 'https://geoportal.valencia.es';
const EMT = 'https://geoportal.emtvalencia.es/EMT/mapfunctions/MapUtilsPetitions.php';
const OTP = 'https://geoportal.emtvalencia.es/opentripplanner-api-webapp/ws/plan';
const STOPS_KEY = 'paradas-v4';

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

async function get(url, ms = 15000, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(ms), cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

/** Hora actual en València, en segundos desde medianoche. */
export function valenciaSeconds(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((x) => [x.type, Number(x.value)]));
  return p.hour * 3600 + p.minute * 60 + p.second;
}

/** Minutos hasta una hora HH:MM[:SS], aunque sea pasada la medianoche. */
export function minutesUntil(time, now = new Date()) {
  const [h, m, s = 0] = time.split(':').map(Number);
  let d = ((h % 24) * 3600 + m * 60 + s) - valenciaSeconds(now);
  if (d < -12 * 3600) d += 86400;
  if (d > 12 * 3600) d -= 86400;
  return Math.floor(d / 60);
}

export function parseMetro(html, now = new Date(), limit = 12) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const deps = [];
  let parsed = 0;
  for (const img of doc.querySelectorAll('.imagenParada img')) {
    const row = img.closest('.imagenParada').parentElement;
    const dest = clean(row.querySelector('b')?.textContent);
    const time = clean(row.textContent).match(/(\d{1,2}:\d{2})(?::\d{2})?$/);
    const line = img.getAttribute('src').match(/linea_metro_(\w+)\./)?.[1];
    if (!dest || !time || !line) continue;
    parsed++;
    const minutes = minutesUntil(time[0], now);
    // La fuente a veces repite filas.
    const repeated = deps.some((d) => d.line === line && d.dest === dest && d.time === time[1]);
    if (minutes >= -1 && !repeated) deps.push({ line, dest, time: time[1], minutes });
  }
  // Si la página cambia de formato, mejor un error que "no hay metros".
  if (!/salidas/i.test(html) || (!parsed && /\d{1,2}:\d{2}/.test(doc.body.textContent))) throw new Error('Formato desconocido');
  return { deps: deps.sort((a, b) => a.minutes - b.minutes).slice(0, limit) };
}

export function parseBus(text) {
  const xml = new DOMParser().parseFromString(text, 'text/xml');
  if (xml.querySelector('parsererror')) throw new Error('Formato desconocido');
  const val = (n, tag) => clean(n.querySelector(tag)?.textContent);
  const deps = [...xml.querySelectorAll('solo_parada > bus, parada_linea > bus')].map((b) => {
    const raw = val(b, 'minutos');
    const n = raw.match(/^\d+/);
    const minutes = n ? Number(n[0]) : /pr[oòó]xim/i.test(raw) ? 0 : null;
    return { line: val(b, 'linea'), dest: val(b, 'destino'), minutes, time: val(b, 'horaLlegada') || (minutes == null ? raw : ''), note: val(b, 'error') };
  }).filter((d) => d.line);
  const error = xml.querySelector('estimacion > error, error')?.textContent;
  const message = error ? clean(new DOMParser().parseFromString(error, 'text/html').body.textContent) : '';
  return { deps: deps.slice(0, 8), message };
}

// Dirección del intermediario de api/metro.mjs en Vercel. Vacía: metro sin retrasos.
export const LIVE_API = 'https://metropolista-app.vercel.app';

const TOGETHER = 50; // ms que se espera para juntar en una petición las estaciones que se piden a la vez
const GROUP = 12; // el máximo que admite api/metro.mjs
let queue = null; // estación: { p, ok, no }
const liveAlone = async (id) => (await get(`${LIVE_API}/api/metro?id=${encodeURIComponent(id)}`, 10000)).json();

/** Llegadas de metro con retrasos, según la web de Metrovalencia. Si una estación falla, solo falla la suya. */
export function fetchMetroLive(id) {
  if (!queue) {
    const mine = queue = new Map();
    setTimeout(() => {
      queue = null;
      const ids = [...mine.keys()].sort();
      while (ids.length) askTogether(ids.splice(0, GROUP), mine);
    }, TOGETHER);
  }
  if (!queue.has(id)) {
    const one = {};
    one.p = new Promise((ok, no) => Object.assign(one, { ok, no }));
    queue.set(id, one);
  }
  return queue.get(id).p;
}
async function askTogether(ids, waiting) {
  // Una sola va como siempre: así comparte la copia de Vercel con las demás visitas.
  if (ids.length === 1) { liveAlone(ids[0]).then(waiting.get(ids[0]).ok, waiting.get(ids[0]).no); return; }
  try {
    const { stations } = await (await get(`${LIVE_API}/api/metro?ids=${ids.map(encodeURIComponent).join()}`, 10000)).json();
    for (const id of ids) {
      const { ok, no } = waiting.get(id);
      const got = stations[id];
      if (got?.deps) ok(got);
      else if (got) no(new Error(got.error));
      else liveAlone(id).then(ok, no); // tardaba más que las otras
    }
  } catch (e) { for (const id of ids) waiting.get(id).no(e); }
}

export async function fetchDepartures(stop, limit) {
  if (optional(stop.kind)) throw new Error('Sin salidas sueltas'); // solo con horario
  if (stop.kind === 'metro') {
    const res = await get(`${GEO}/geoportal-services/api/v1/salidas-metro.html?estacion=${encodeURIComponent(stop.id)}&lang=es`);
    return parseMetro(await res.text(), new Date(), limit);
  }
  const res = await get(`${EMT}?sec=getSAE&parada=${encodeURIComponent(stop.id)}&adaptados=false&idioma=es&nocache=${Date.now()}`);
  return (typeof DOMParser === 'undefined' ? parseBusText : parseBus)(await res.text());
}

/** Lo mismo que parseBus donde no hay DOMParser (el conector). */
export function parseBusText(text) {
  if (!/<estimacion/.test(text)) throw new Error('Formato desconocido');
  const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const val = (part, tag) => clean((part.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1] ?? '').replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&(?:#(\d+)|(\w+));/g, (m, d, n) => (d ? String.fromCodePoint(Number(d)) : names[n] ?? m)));
  return { message: '', deps: [...text.matchAll(/<bus>([\s\S]*?)<\/bus>/g)].map(([, b]) => {
    const raw = val(b, 'minutos');
    const n = raw.match(/^\d+/);
    return { line: val(b, 'linea'), dest: val(b, 'destino'), minutes: n ? Number(n[0]) : /pr[oòó]xim/i.test(raw) ? 0 : null, time: val(b, 'horaLlegada'), note: val(b, 'error') };
  }).filter((d) => d.line).slice(0, 8) };
}

const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

export function parseBusPlans(data, now = new Date()) {
  if (data.error) return [];
  const mins = (t) => Math.floor((new Date(t) - now) / 60000);
  return list(data.plan?.itineraries?.itinerary ?? data.plan?.itinerary).map((it) => {
    const legs = list(it.legs?.leg).map((l) => {
      const min = Math.max(1, Math.round(Number(l.duration) / 60000));
      if (l['@mode'] === 'WALK') return { mode: 'walk', min, fromName: clean(l.from?.name), toName: clean(l.to?.name) };
      return {
        mode: 'bus', line: clean(l['@route']), dest: clean(l['@headsign']), min, dep: mins(l.startTime),
        time: new Date(l.startTime).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }),
        fromName: clean(l.from?.name), toName: clean(l.to?.name), stopId: clean(l.from?.stopId),
      };
    });
    return { kind: 'bus', confirmed: true, legs, arrive: mins(it.endTime) };
  }).filter((p) => p.legs.some((l) => l.mode === 'bus')).slice(0, 3);
}

/** Planificador de la EMT: solo calcula autobuses. */
export async function fetchBusPlans(from, to, now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', year: '2-digit', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((x) => [x.type, x.value]));
  const q = new URLSearchParams({
    fromPlace: `${from.lat.toFixed(6)},${from.lon.toFixed(6)}`, toPlace: `${to.lat.toFixed(6)},${to.lon.toFixed(6)}`,
    time: `${p.hour}:${p.minute}`, date: `${p.day}/${p.month}/${p.year}`, dateEnglish: `${p.month}/${p.day}/${p.year}`,
    mode: 'BUSISH,WALK', arriveBy: 'false', wheelchair: 'false', optimize: 'QUICK', maxWalkDistance: '1000',
  });
  const res = await get(`${OTP}?${q}&intermediatePlaces`, 20000, { Accept: 'application/json' });
  return parseBusPlans(await res.json(), now);
}

/** Entrega el listado guardado al momento y, si ha cambiado, el nuevo. Es el mismo de los horarios: sus líneas están al día. */
export async function loadStops(onList) {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(STOPS_KEY)) ?? []; } catch { /* sin listado */ }
  if (saved.length) onList(saved.filter(visible));
  try {
    const nets = await Promise.all(KINDS.map((kind) => json(`horarios/${kind}/paradas.json`)
      .then((all) => all.map(([id, name, lines, lat, lon]) => ({ kind, id, name: clean(name), lines: lines.join(', '), lat, lon })))
      .catch((e) => { if (!optional(kind)) throw e; return saved.filter((s) => s.kind === kind); }))); // sin Cercanías o MetroBus, lo demás sigue
    const list = nets.flat();
    if (JSON.stringify(list) === JSON.stringify(saved)) return;
    try { localStorage.setItem(STOPS_KEY, JSON.stringify(list)); localStorage.removeItem('paradas-v3'); } catch { /* almacenamiento bloqueado */ }
    onList(list.filter(visible));
  } catch (e) {
    if (!saved.length) throw e;
  }
}
