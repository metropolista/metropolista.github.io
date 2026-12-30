// Conector MCP: permite preguntar a Metropolista desde Claude y otras apps de IA. Solo lectura y sin datos personales.
// Atiende la revisión 2026-07-28 (sin sesión) y las anteriores, que empiezan con `initialize`.
import { json, setBase, valenciaNow, addDays, departuresOfDay, mergeLive, nightNote, dayName, dayDiff, hhmm } from '../timetable.js';
import { fetchMetroLive } from '../sources.js';
import { planCombined } from '../combine.js';
import { metres, walkMinutes } from '../planner.js';
import { addressAt, findAddress, searchPlaces } from '../places.js';

const APP = 'https://metropolista.github.io/';
setBase(APP);
const MODERN = ['2026-07-28'];
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const INFO = { name: 'metropolista', title: 'Metropolista', version: '1.1.0' };
const INSTRUCTIONS = 'Metro y tranvía de Metrovalencia y autobuses de la EMT de València: salidas (el metro, con retrasos en directo; el bus, según horario, con el directo en la app) y trayectos que combinan metro y bus. '
  + 'Las horas son de València. Si la persona da una dirección, pásala tal como la ha escrito, con calle y número ("Calle Colón 27"): Metropolista busca el punto. No estimes nunca coordenadas; pásalas solo si vienen de la ubicación de la persona o de esta misma herramienta. Di siempre a qué dirección lleva el trayecto. '
  + 'Responde breve y termina siempre con el enlace de Metropolista que devuelve la herramienta, en Markdown, para abrir la app con la consulta ya puesta. Para ayudar a elegir paradas favoritas, pregunta por casa, trabajo u otros sitios habituales, usa buscar_parada con cada uno, propone pocas (primero metro, luego bus) y da el enlace de favoritas solo con las elegidas. No es un servicio oficial.';

const PLACE = 'Nombre de estación o parada ("Xàtiva"), número de parada de bus ("2221"), código devuelto por buscar_parada ("metro:71") o dirección con calle y número, y municipio si no es València ("Calle Colón 27"). Coordenadas ("39.4702,-0.3768,Mi ubicación") solo si son la ubicación real de la persona o las ha devuelto esta herramienta: no las estimes.';
const DATE = { type: 'string', description: 'Día AAAA-MM-DD en València. Por defecto, hoy.' };
const NETS = { metro_y_bus: ['metro', 'bus'], metro: ['metro'], bus: ['bus'] };
const LINK_MODE = { metro_y_bus: 'both', metro: 'metro', bus: 'bus' };
const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const TOOLS = [
  {
    name: 'buscar_parada', title: 'Buscar parada', annotations: readOnly,
    description: 'Busca estaciones de metro y paradas de bus de València por nombre o número, o las más cercanas a una dirección. Sirve para aclarar un nombre ambiguo o para proponer paradas favoritas cerca de casa.',
    inputSchema: {
      type: 'object', required: ['lugar'], additionalProperties: false,
      properties: { lugar: { type: 'string', maxLength: 120, description: PLACE }, medio: { type: 'string', enum: Object.keys(NETS), description: 'Por defecto, metro_y_bus.' } },
    },
  },
  {
    name: 'planificar_trayecto', title: 'Planificar trayecto', annotations: readOnly,
    description: 'Calcula cómo ir de un sitio a otro en València en metro, bus o combinando los dos, con horas de salida, transbordos y llegada. Usa llegar_antes_de para saber a qué hora salir.',
    inputSchema: {
      type: 'object', required: ['origen', 'destino'], additionalProperties: false,
      properties: {
        origen: { type: 'string', maxLength: 120, description: PLACE }, destino: { type: 'string', maxLength: 120, description: PLACE },
        medio: { type: 'string', enum: Object.keys(NETS), description: 'Por defecto, metro_y_bus.' },
        fecha: DATE,
        salir_a: { type: 'string', description: 'Hora mínima de salida, HH:MM. Por defecto, ahora.' },
        llegar_antes_de: { type: 'string', description: 'Hora límite de llegada, HH:MM. No se combina con salir_a.' },
      },
    },
  },
  {
    name: 'proximas_salidas', title: 'Próximas salidas', annotations: readOnly,
    description: 'Próximas salidas de una estación de metro o parada de bus de València, con retrasos en directo si es metro y son de hoy, y la última del día.',
    inputSchema: {
      type: 'object', required: ['parada'], additionalProperties: false,
      properties: {
        parada: { type: 'string', maxLength: 120, description: PLACE },
        linea: { type: 'string', maxLength: 10, description: 'Solo esta línea, por ejemplo "3" o "C1".' },
        destino: { type: 'string', maxLength: 80, description: 'Solo hacia este final de línea.' },
        fecha: DATE,
        desde: { type: 'string', description: 'Hora HH:MM desde la que mirar. Por defecto, ahora si es hoy.' },
      },
    },
  },
];

/** Error que la IA puede leer y corregir. */
class Hint extends Error {}
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const code = (s) => `${s.kind}:${s.id}`;
const label = (s) => (s.kind === 'place' ? `${s.name}${s.where ? ` (${s.where})` : ''}` : `${s.name} (${s.kind === 'metro' ? 'metro' : `bus, parada ${s.id}`}, ${s.lines.length > 1 ? 'líneas' : 'línea'} ${s.lines.join(', ')}) [${code(s)}]`);

async function allStops() {
  const nets = await Promise.all(['metro', 'bus'].map(async (kind) => (await json(`horarios/${kind}/paradas.json`)).map(([id, name, lines, lat, lon]) => ({ kind, id, name, lines, lat, lon }))));
  return nets.flat();
}
function matches(stops, text) {
  const q = norm(text);
  if (!q) return [];
  const words = q.split(' ');
  const score = (s) => {
    const n = norm(s.name);
    return n === q ? 0 : n.startsWith(`${q} `) ? 1 : ` ${n} `.includes(` ${q} `) ? 2 : words.every((w) => ` ${n}`.includes(` ${w}`)) ? 3 : 9;
  };
  const scored = stops.map((s) => [score(s), s]);
  const limit = scored.some(([n]) => n < 3) ? 3 : 9; // las coincidencias flojas, solo si no hay otras
  return scored.filter(([n]) => n < limit)
    .sort((a, b) => a[0] - b[0] || (a[1].kind === 'bus') - (b[1].kind === 'bus') || a[1].name.length - b[1].name.length).map(([n, s]) => ({ ...s, score: n }));
}
function point(text) {
  const m = String(text).match(/^\s*(-?\d{1,2}\.\d+)\s*[,;]\s*(-?\d{1,3}\.\d+)\s*(?:[,;]\s*(.*))?$/);
  if (!m) return null;
  const [lat, lon] = [Number(m[1]), Number(m[2])];
  if (lat < 39 || lat > 40.2 || lon < -1.2 || lon > 0) throw new Hint('Esas coordenadas quedan fuera del área de València. El orden es latitud,longitud.');
  return { kind: 'place', id: `${lat},${lon}`, name: (m[3] || 'Punto elegido').trim().slice(0, 60), lat, lon, lines: [] };
}
/** Un punto no se da por bueno sin decir dónde cae. Con calle y número en el nombre, manda la dirección y no las coordenadas. */
async function locate(text) {
  const at = point(text);
  const got = await findAddress(at ? at.name : text).catch(() => { throw new Hint('El buscador de direcciones no responde y no se puede comprobar el punto. Prueba en un momento o usa el nombre de una parada cercana.'); });
  if (got?.place) {
    const { want: { label: extra }, place } = got;
    const off = at ? metres(at, place) : 0;
    return { ...place, lines: [], name: extra ? `${extra.slice(0, 40)}, ${place.name}` : place.name, where: `${extra ? `${place.name}, ` : ''}${place.detail}${off > 50 ? `; corregido: las coordenadas recibidas estaban a ${Math.round(off / 10) * 10} m` : ''}` };
  }
  if (got) {
    const asked = `${got.want.text}`;
    throw new Hint(`No se encuentra el portal exacto de "${asked}".${got.near.length ? ` Parecidas:\n${got.near.map((n) => `- ${n}`).join('\n')}\n` : ' '}Pregunta a la persona cuál es o si falta el municipio, y repite con la dirección completa. No uses coordenadas estimadas.`);
  }
  if (!at) return null;
  const near = await addressAt(at).catch(() => null);
  return { ...at, where: near ? `punto junto a ${near}` : 'punto sin comprobar' };
}
/** Parada, dirección o lugar escrito por la persona. */
async function findEnd(stops, text) {
  const exact = matches(stops, text).filter((h) => h.score === 0);
  if (!exact.length) {
    const spot = await locate(text);
    if (spot) return spot;
  }
  const sure = exact.length || /^\s*((metro|bus):)?\d+\s*$/i.test(text) || matches(stops, text).length;
  if (sure) return resolve(stops, text);
  const found = await searchPlaces(text).catch(() => []);
  const spots = (await Promise.all(found.slice(0, 5).map(async (p) => ({ p, at: await p.locate().catch(() => null) })))).filter(({ at }) => at?.lat);
  if (!spots.length) return resolve(stops, text); // explica que no hay ninguna
  // Los lugares por su nombre se confunden con facilidad: los elige la persona.
  throw new Hint(`"${text}" no es una parada. Si sabes la calle y el número, repite con ellos. Si no, confirma con la persona cuál de estos sitios es y repite con su línea:\n${spots.map(({ p, at }) => `- ${at.lat.toFixed(5)},${at.lon.toFixed(5)},${p.name}${p.detail ? ` (${p.detail})` : ''}`).join('\n')}`);
}
function resolve(stops, text, { place = true } = {}) {
  const at = point(text);
  if (at) {
    if (place) return at;
    throw new Hint('Aquí hace falta una parada. Usa buscar_parada con ese sitio para ver las cercanas.');
  }
  const [, kind, id] = String(text).trim().match(/^(?:(metro|bus):)?(\d+)$/i) ?? [];
  if (id) {
    const s = stops.find((x) => x.kind === (kind ?? 'bus').toLowerCase() && x.id === id);
    if (s) return s;
    throw new Hint(`No existe la parada ${text}.`);
  }
  const hits = matches(stops, text);
  if (!hits.length) throw new Hint(`No hay ninguna parada llamada "${text}". Prueba con otro nombre o con la calle y el número.`);
  const top = hits.filter((h) => h.score === hits[0].score);
  // Un nombre exacto de estación gana a las paradas de bus que se llaman parecido.
  if (top.length === 1 || (top[0].score === 0 && top[0].kind === 'metro')) return top[0];
  // Varias paradas del mismo sitio: para un trayecto vale el punto medio.
  if (place) {
    const mean = (k) => Number((top.reduce((t, h) => t + h[k], 0) / top.length).toFixed(6));
    const mid = { kind: 'place', name: String(text).trim().slice(0, 60), lat: mean('lat'), lon: mean('lon'), lines: [] };
    if (top.every((h) => metres(h, mid) < 350)) return { ...mid, id: `${mid.lat},${mid.lon}` };
  }
  throw new Hint(`Hay varias paradas para "${text}". Elige una y repite con su código:\n${hits.slice(0, 8).map((s) => `- ${label(s)}`).join('\n')}`);
}
function clockOf(text, field) {
  const m = String(text).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Hint(`${field} debe tener el formato HH:MM.`);
  return Number(m[1]) * 60 + Number(m[2]);
}
function dateOf(text, today) {
  if (!text) return today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) throw new Hint('fecha debe tener el formato AAAA-MM-DD.');
  if (dayDiff(text, today) < 0) throw new Hint(`Esa fecha ya ha pasado. Hoy es ${today}.`);
  return text;
}
const favLink = (list) => `Para añadirlas a favoritas en Metropolista (deja en el enlace solo los códigos elegidos): ${APP}#/favoritas/${list.map(code).join(',')}`;
const longDay = (d) => dayName(d, { weekday: 'long', day: 'numeric', month: 'long' });
const soon = (p, ms) => Promise.race([p, new Promise((_, no) => { setTimeout(no, ms, new Error('Sin respuesta')); })]);

const run = {
  async buscar_parada({ lugar, medio = 'metro_y_bus' }) {
    const stops = (await allStops()).filter((s) => NETS[medio].includes(s.kind));
    const known = matches(stops, lugar);
    const at = known.some((h) => h.score === 0) ? null : await locate(lugar) ?? (known.length || /^\s*((metro|bus):)?\d+\s*$/i.test(lugar) ? null : await findEnd(stops, lugar));
    if (at) {
      const near = stops.map((s) => ({ s, m: metres(at, s) })).filter((x) => x.m <= 1000).sort((a, b) => a.m - b.m);
      const pick = [...near.filter((x) => x.s.kind === 'metro').slice(0, 3), ...near.filter((x) => x.s.kind === 'bus').slice(0, 8)];
      if (!pick.length) return `No hay paradas a menos de 1 km de ${label(at)}.\nMetropolista: ${APP}`;
      return `Paradas cerca de ${label(at)}:\n${pick.map(({ s, m }) => `- ${label(s)}: ${Math.max(1, walkMinutes(m))} min andando. ${APP}#/parada/${s.kind}/${s.id}`).join('\n')}\n${favLink(pick.map((x) => x.s))}`;
    }
    const hits = /^\d+$|^(metro|bus):/i.test(lugar.trim()) ? [resolve(stops, lugar)] : known;
    if (!hits.length) return `No hay ninguna parada llamada "${lugar}".`;
    return `${hits.slice(0, 12).map((s) => `- ${label(s)}. ${APP}#/parada/${s.kind}/${s.id}`).join('\n')}${hits.length > 12 ? `\nY ${hits.length - 12} más.` : ''}\n${favLink(hits.slice(0, 12))}`;
  },

  async proximas_salidas({ parada, linea, destino, fecha, desde }) {
    const now = valenciaNow();
    const date = dateOf(fecha, now.date);
    const stop = resolve(await allStops(), parada, { place: false });
    let deps = await departuresOfDay(stop, date);
    if (!deps) throw new Hint(`No hay horario publicado para el ${longDay(date)}.`);
    const from = desde ? clockOf(desde, 'desde') : date === now.date ? now.minute : 0;
    let live = false;
    // La EMT no responde a los servidores de Vercel: el directo del bus solo se ve en la app.
    if (stop.kind === 'metro' && date === now.date && from <= now.minute + 60) {
      try {
        const got = await soon(fetchMetroLive(stop.id), 6000);
        live = got.deps.length > 0;
        deps = mergeLive(deps, got.deps, now.minute, date, true);
      } catch { /* queda el horario previsto */ }
    }
    const wanted = deps.filter((d) => (!linea || norm(d.line) === norm(linea)) && (!destino || norm(d.dest).includes(norm(destino))));
    if (!wanted.length && (linea || destino)) {
      throw new Hint(`Sin salidas con ese filtro. En ${stop.name} hay: ${[...new Set(deps.map((d) => `línea ${d.line} a ${d.dest}`))].join('; ')}.`);
    }
    const next = wanted.filter((d) => d.at >= from).slice(0, 10);
    const rows = next.map((d) => {
      const left = d.at - now.minute;
      const wait = date === now.date && left <= 90 ? ` (${left <= 0 ? 'ahora' : `en ${left} min`})` : '';
      const state = d.live ? `, en directo${d.planned && d.planned !== d.time ? `, prevista a las ${d.planned}` : ''}` : '';
      return `- ${d.time}${wait}, línea ${d.line} a ${d.dest}${state}${d.date !== date ? `, ya ${longDay(d.date)}` : ''}`;
    });
    const last = new Map(wanted.filter((d) => !d.next).map((d) => [`línea ${d.line} a ${d.dest}`, d.time]));
    return [
      `${label(stop)}, ${longDay(date)}${date === now.date ? `, consultado a las ${hhmm(now.minute)}` : ''}:`,
      ...(rows.length ? rows : ['No quedan salidas.']),
      `Última del día: ${[...last].slice(0, 12).map(([k, t]) => `${k}, ${t}`).join('; ') || 'sin servicio'}.`,
      live ? 'Lo que no dice "en directo" es horario previsto.' : `Es el horario previsto, sin retrasos.${stop.kind === 'bus' && date === now.date ? ' Los minutos en directo del bus se ven al abrir el enlace.' : ''}`,
      ...(stop.kind === 'metro' && nightNote(date) ? [nightNote(date)] : []),
      `Ver en Metropolista: ${APP}#/parada/${stop.kind}/${stop.id}`,
    ].join('\n');
  },

  async planificar_trayecto({ origen, destino, medio = 'metro_y_bus', fecha, salir_a: leave, llegar_antes_de: arrive }) {
    if (leave && arrive) throw new Hint('Indica salir_a o llegar_antes_de, no los dos.');
    const now = valenciaNow();
    const arriveBy = arrive ? clockOf(arrive, 'llegar_antes_de') : null;
    const early = arriveBy != null && arriveBy < 240; // de madrugada se puede salir antes de medianoche
    // «Antes de las 00:30», dicho por la noche y sin fecha, es la madrugada que viene.
    const date = !fecha && early && arriveBy < now.minute ? addDays(now.date, 1) : dateOf(fecha, now.date);
    const base = early ? addDays(date, -1) : date; // los minutos se cuentan desde las 00:00 de este día
    const nowAt = now.minute - dayDiff(base, now.date) * 1440;
    const by = early ? arriveBy + 1440 : arriveBy;
    const today = date === now.date;
    const stops = await allStops();
    const [from, to] = await Promise.all([findEnd(stops, origen), findEnd(stops, destino)]);
    if (code(from) === code(to)) throw new Hint('El origen y el destino son el mismo sitio.');
    let minute = leave ? clockOf(leave, 'salir_a') : today ? now.minute : 480;
    if (by != null) minute = Math.max(nowAt, 0, by - 240);
    if ((by ?? minute) < nowAt) throw new Hint(`Esa hora ya ha pasado. Ahora son las ${hhmm(now.minute)}. Para mañana, indica la fecha.`);
    let plans;
    try {
      plans = await planCombined(from, to, stops, NETS[medio], { now: { date: base, minute }, live: today && arriveBy == null && minute === now.minute, liveNets: ['metro'], arriveBy: by });
    } catch (e) {
      if (e.message === 'Día sin horario') throw new Hint(`Todavía no hay horario publicado para el ${longDay(date)}.`);
      throw e;
    }
    const rides = (p) => p.legs.filter((l) => l.mode !== 'walk');
    if (arriveBy != null) plans.sort((a, b) => rides(b)[0].dep - rides(a)[0].dep);
    const end = (s) => encodeURIComponent(s.kind === 'place' ? `p:${s.lat}:${s.lon}:${s.name}` : code(s));
    const link = `${APP}#/ir/${end(from)}/${end(to)}/${LINK_MODE[medio]}`;
    const onFoot = walkMinutes(metres(from, to));
    const text = plans.slice(0, 4).map((p, i) => {
      const first = p.legs[0].mode === 'walk' ? p.legs[0].min : 0;
      const start = minute + rides(p)[0].dep - first;
      const wait = start - nowAt <= 90 ? ` (${start <= nowAt ? 'ya' : `en ${start - nowAt} min`})` : '';
      const n = rides(p).length - 1;
      return [`Opción ${i + 1}: sal a las ${hhmm(start)}${wait}, llegas hacia las ${hhmm(minute + p.arrive)}, ${n ? `${n} ${n > 1 ? 'transbordos' : 'transbordo'}` : 'sin transbordo'}.`,
        ...p.legs.map((l) => (l.mode === 'walk' ? `- Anda ${l.min} min hasta ${l.toName}`
          : `- ${l.time} ${l.mode === 'metro' ? 'Metro' : 'Bus'} línea ${l.line} dirección ${l.dest}${l.live ? ' (en directo)' : ''}: de ${l.fromName}${l.stopId ? ` (parada ${l.stopId})` : ''} a ${l.toName}, ${l.min} min`))].join('\n');
    });
    return [
      `De ${label(from)} a ${label(to)}, ${longDay(date)}${arriveBy != null ? `, llegando antes de las ${hhmm(arriveBy)}` : ''}. En València son las ${hhmm(now.minute)}.`,
      ...(text.length ? text : [`No se han encontrado viajes${medio === 'metro_y_bus' ? '' : `. Prueba con medio metro_y_bus`}.`]),
      ...(onFoot <= 20 ? [`Andando son unos ${onFoot} min.`] : []),
      ...(medio !== 'bus' && (nightNote(date) || nightNote(base)) ? [nightNote(date) || nightNote(base)] : []),
      `Ver en Metropolista: ${link}`,
      ...(!today || leave || arrive ? ['El enlace abre el mismo trayecto, pero calculado para salir en ese momento.'] : []),
    ].join('\n');
  },
};

function check(tool, args) {
  if (args == null || typeof args !== 'object' || Array.isArray(args)) throw new Hint('Faltan los datos de la consulta.');
  const { properties, required } = tool.inputSchema;
  for (const k of required) if (args[k] == null || !String(args[k]).trim()) throw new Hint(`Falta "${k}".`);
  const out = {};
  for (const [k, v] of Object.entries(args)) {
    const p = Object.hasOwn(properties, k) ? properties[k] : null;
    if (!p) throw new Hint(`No existe el dato "${k}".`);
    if (v == null || v === '') continue;
    if (typeof v !== 'string' || v.length > (p.maxLength ?? 20)) throw new Hint(`"${k}" no es válido.`);
    if (p.enum && !p.enum.includes(v)) throw new Hint(`"${k}" debe ser uno de: ${p.enum.join(', ')}.`);
    out[k] = v;
  }
  return out;
}
async function call({ name, arguments: args = {} }) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw Object.assign(new Error(`Unknown tool: ${name}`), { code: -32602 });
  try {
    return { content: [{ type: 'text', text: await run[name](check(tool, args)) }], isError: false };
  } catch (e) {
    if (!(e instanceof Hint)) console.error(name, e);
    return { content: [{ type: 'text', text: e instanceof Hint ? e.message : 'Metropolista no ha podido consultar los horarios. Inténtalo de nuevo en un momento.' }], isError: true };
  }
}

/** Respuesta a un mensaje: [estado HTTP, cuerpo]. */
export async function answer(msg) {
  const { id, method, params = {} } = msg ?? {};
  const fail = (status, c, message, data) => [status, { jsonrpc: '2.0', id: id ?? null, error: { code: c, message, ...(data && { data }) } }];
  if (msg?.jsonrpc !== '2.0' || typeof method !== 'string') return fail(400, -32600, 'Invalid Request');
  if (id == null) return [202, null];
  const version = params?._meta?.['io.modelcontextprotocol/protocolVersion'];
  const modern = version != null;
  if (modern && !MODERN.includes(version)) return fail(400, -32022, 'Unsupported protocol version', { supported: [...MODERN, ...LEGACY], requested: version });
  const ok = (result) => [200, { jsonrpc: '2.0', id, result: modern ? { resultType: 'complete', ...result, _meta: { 'io.modelcontextprotocol/serverInfo': INFO } } : result }];
  const cache = modern ? { ttlMs: 3600000, cacheScope: 'public' } : {};
  if (method === 'tools/list') return ok({ tools: TOOLS, ...cache });
  if (method === 'tools/call') {
    try { return ok(await call(params)); } catch (e) { return fail(modern ? 400 : 200, e.code ?? -32603, e.message); }
  }
  if (modern && method === 'server/discover') return ok({ supportedVersions: [...MODERN, ...LEGACY], capabilities: { tools: {} }, instructions: INSTRUCTIONS, ...cache });
  if (!modern && method === 'initialize') {
    return ok({ protocolVersion: LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], capabilities: { tools: {} }, serverInfo: INFO, instructions: INSTRUCTIONS });
  }
  if (!modern && method === 'ping') return ok({});
  return fail(modern ? 404 : 200, -32601, 'Method not found');
}

// Límite de consultas por minuto en cada copia del servidor. Es holgado por dirección porque
// las apps de IA llaman desde direcciones que comparten muchas personas.
const PER_CALLER = 60;
const TOTAL = 300;
let minute = 0;
let calls = new Map();
export function allowed(caller, now = Date.now()) {
  const m = Math.floor(now / 60000);
  if (m !== minute) { minute = m; calls = new Map(); } // no queda nada del minuto anterior
  const [mine, all] = [(calls.get(caller) ?? 0) + 1, (calls.get('') ?? 0) + 1];
  if (mine > PER_CALLER || all > TOTAL) return false;
  calls.set(caller, mine).set('', all);
  return true;
}

export default async function handler(req, res) {
  // Datos públicos y sin sesión: se puede consultar desde cualquier origen.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST, OPTIONS'); return res.status(405).json({ error: 'Conector MCP de Metropolista. Añade esta dirección en tu app de IA.' }); }
  let body;
  try { body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; } catch { body = undefined; }
  if (!body || Array.isArray(body)) return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  if (body.method === 'tools/call' && !allowed(String(req.headers['x-real-ip'] ?? 'desconocido'))) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ jsonrpc: '2.0', id: body.id ?? null, error: { code: -32000, message: 'Demasiadas consultas. Vuelve a intentarlo en un minuto.' } });
  }
  const [status, out] = await answer(body);
  return out ? res.status(status).json(out) : res.status(status).end();
}
