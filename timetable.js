// Horario oficial (GTFS de Metrovalencia y de la EMT) preparado por scripts/horarios.py.
// horarios/<red>/dias.json: { days: { 'AAAA-MM-DD': tipoDeDia }, guess }. El tipo es una huella de los viajes de ese día:
// si dos ficheros son de versiones distintas no coincide, y así nunca se enseña el horario de otro día.
// horarios/<red>/<parada>.json: { dest: [nombres], byDay: { tipoDeDia: lista },
//   lists: [[[línea, destino, primer minuto, diferencias...], ...]] }
import { tr, locale } from './i18n.js';

const cache = new Map();
let base = '';
/** Fuera de la página (en el conector) los ficheros se piden con su dirección completa. */
export const setBase = (url) => { base = url; };
export function json(path, reload = false) {
  if (reload || !(cache.get(path)?.until > Date.now())) {
    const p = fetch(base + path, { signal: AbortSignal.timeout(15000), ...(reload && { cache: 'reload' }) }).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
    p.catch(() => { if (cache.get(path)?.p === p) cache.delete(path); });
    cache.set(path, { p, until: Date.now() + 3600000 });
  }
  return cache.get(path).p;
}

/** Fecha y minuto del día en València. */
export function valenciaNow(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minute: Number(p.hour) * 60 + Number(p.minute) };
}
export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dayDiff = (a, b) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000);
export const dayName = (date, options = { weekday: 'long' }) => new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
export const inMinutes = (m) => (m <= 0 ? tr`Ahora` : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
/** Qué destaca y qué va debajo, igual en toda la app: a menos de una hora, los minutos; a partir de ahí, la hora. */
export const lead = (m, time) => (m < 60 || !time ? [inMinutes(m), time] : [time, tr`en ${inMinutes(m)}`]);
export const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Días con horario publicado, desde hoy. */
export async function availableDays(kind) {
  const { days } = await json(`horarios/${kind}/dias.json`);
  const { date } = valenciaNow();
  return Object.keys(days).filter((d) => d >= date).sort();
}

async function serviceDay({ kind, id }, date) {
  const get = (reload) => Promise.all([json(`horarios/${kind}/dias.json`, reload), json(`horarios/${kind}/${encodeURIComponent(id)}.json`, reload)]);
  let [{ days }, st] = await get();
  if (date in days && !(days[date] in st.byDay)) [{ days }, st] = await get(true);
  if (!(date in days)) return null;
  if (!(days[date] in st.byDay)) throw new Error('Horarios de versiones distintas');
  const out = [];
  for (const [line, dest, ...steps] of st.lists[st.byDay[days[date]]] ?? []) {
    let min = 0;
    for (const s of steps) { min += s; out.push({ min, line, dest: st.dest[dest] }); }
  }
  return out;
}

/** Líneas sin horario publicado desde un día, que llevan el de antes: { línea: [primer día, 'AAAA-MM' del que sale] }. Solo pasa en MetroBus. */
export const guesses = async (kind) => (kind === 'amb' ? (await json('horarios/amb/dias.json')).guess ?? {} : {});
/** Mes del que sale el horario de una línea ese día, o '' si es el publicado. */
export const guessOf = (guess, line, date) => (guess[line] && date >= guess[line][0] ? dayName(`${guess[line][1]}-15`, { month: 'long' }) : '');

/** Todos los viajes de una fecha, o null si no hay horario publicado. */
export async function tripsOf(kind, date) {
  const find = async (reload) => {
    const { days } = await json(`horarios/${kind}/dias.json`, reload);
    return date in days ? json(`horarios/${kind}/viajes-${days[date]}.json`) : null;
  };
  try { return await find(); } catch { return find(true); } // el fichero de ese día puede haber cambiado de nombre
}

/**
 * En Nochevieja y la noche siguiente la web oficial cambia el servicio nocturno del metro y el GTFS no lo recoge.
 * Solo se dice si la hora que se mira cae en una de esas noches, de las 22:00 a las 6:00. `at`: minutos desde las 00:00 de `date`.
 */
export function nightNote(date, at) {
  const day = addDays(date, Math.floor((at - 360) / 1440)); // hasta las 6:00 sigue siendo la noche anterior
  if ((((at - 360) % 1440) + 1440) % 1440 < 960) return '';
  return day.endsWith('-12-31') ? tr`Nochevieja: el servicio nocturno puede variar. Confírmalo en Metrovalencia.`
    : day.endsWith('-01-01') ? tr`Esta noche el servicio nocturno puede variar. Confírmalo en Metrovalencia.` : '';
}

/**
 * Salidas de un solo día de servicio: desde la primera de la mañana hasta la última de la noche, aunque pase de las doce.
 * De madrugada, hoy incluye también lo que queda del servicio de anoche. Al final van las dos primeras del día siguiente (`next`).
 */
/** Líneas y destinos que pasan por una parada en los días publicados: [{ line, dest }], por línea y de más a menos salidas. */
export async function destinationsOf({ kind, id }) {
  const st = await json(`horarios/${kind}/${encodeURIComponent(id)}.json`);
  const count = new Map();
  for (const n of new Set(Object.values(st.byDay))) {
    for (const [line, dest, ...times] of st.lists[n] ?? []) {
      const k = JSON.stringify([line, st.dest[dest]]);
      count.set(k, (count.get(k) ?? 0) + times.length);
    }
  }
  return [...count].map(([k, n]) => { const [line, dest] = JSON.parse(k); return { line, dest, n }; })
    .sort((a, b) => a.line.localeCompare(b.line, 'es', { numeric: true }) || b.n - a.n);
}

// `keep`: qué salidas del día siguiente interesan cuando se ven solo algunas líneas.
export async function departuresOfDay(stop, date, keep = () => true) {
  const now = valenciaNow();
  const night = date === now.date && now.minute < 240;
  const [prev, day, after] = await Promise.all([night ? serviceDay(stop, addDays(date, -1)) : null, serviceDay(stop, date), serviceDay(stop, addDays(date, 1))]);
  if (!day) return null;
  const last = (prev ?? []).filter((d) => d.min >= 1440).map((d) => ({ ...d, min: d.min - 1440 }));
  const sorted = (list) => list
    .map((d) => ({ at: d.min, line: d.line, dest: d.dest, time: hhmm(d.min), date: addDays(date, Math.floor(d.min / 1440)), next: d.next }))
    .sort((a, b) => a.at - b.at);
  const own = sorted([...last, ...day]);
  const end = own.at(-1)?.at ?? 0;
  const next = sorted((after ?? []).map((d) => ({ ...d, min: d.min + 1440, next: true })).filter((d) => d.min >= end && keep(d))).slice(0, 2);
  return [...own, ...next];
}

/**
 * Salidas alrededor de una fecha, para el planificador: ese día completo y la mañana siguiente.
 * `at` son minutos desde las 00:00 del día elegido; `date`, la fecha real de cada salida.
 */
export async function departuresAround(stop, date) {
  const [prev, day, next] = await Promise.all([-1, 0, 1].map((n) => serviceDay(stop, addDays(date, n))));
  if (!day) return null;
  const all = [];
  const add = (list, shift) => list?.forEach((d) => {
    const at = d.min + shift;
    if (at < 0 || at >= 1440 + 720) return;
    all.push({ at, line: d.line, dest: d.dest, time: hhmm(d.min), date: at < 1440 ? date : addDays(date, 1) });
  });
  add(prev, -1440); // servicio de anoche pasada la medianoche
  add(day, 0);
  add(next, 1440);
  return all.sort((a, b) => a.at - b.at);
}

/** «4 min de retraso», o nada. Con un minuto no se avisa: las dos horas van redondeadas y puede no ser real. */
export const lateText = (min) => (min >= 2 ? tr`${min} min de retraso` : '');

/** El retraso o, en MetroBus, también lo que va adelantado: pasa a menudo y el que llega a la hora prevista lo pierde. */
export const driftText = (min, kind) => (kind === 'amb' && min <= -2 ? tr`${-min} min adelantado` : lateText(min));

/**
 * Empareja en orden las llegadas en directo con las salidas previstas de su misma línea: un tren no adelanta a otro.
 * Entre dos repartos gana el de menos retraso, pero ir adelantado o saltarse una salida que aún no ha pasado cuesta más.
 * `early`: cuántos minutos puede ir adelantado; un metro casi nada, un bus más.
 * Dejar suelta una llegada que no está en el horario cuesta poco: si no, una sola retrasaría a todas las demás.
 */
function pair(planned, live, minute, early) {
  const inf = Infinity;
  // cost[i]: lo mejor con las llegadas vistas hasta ahora y las `i` primeras salidas.
  const skip = (p) => (p.at >= minute ? 4 : 0);
  let row = { cost: [0], links: [null] };
  for (const p of planned) { row.cost.push(row.cost.at(-1) + skip(p)); row.links.push(null); }
  for (const l of live) {
    const next = { cost: [row.cost[0] + 40], links: [row.links[0]] };
    for (let i = 1; i <= planned.length; i++) {
      const p = planned[i - 1];
      const late = l.at - p.at;
      const options = [
        [late < -early || late > 25 ? inf : row.cost[i - 1] + Math.min(39, late < 0 ? -8 * late - 5 : late * late / 10), { l, p, before: row.links[i - 1] }],
        [next.cost[i - 1] + skip(p), next.links[i - 1]],
        [row.cost[i] + 40, row.links[i]], // llegada sin salida prevista: se enseña aparte
      ];
      const [cost, links] = options.reduce((x, y) => (y[0] < x[0] ? y : x));
      next.cost.push(cost);
      next.links.push(links);
    }
    row = next;
  }
  // Lo que queda detrás de la última llegada no se ha saltado: solo está más lejos.
  let best = [inf, null];
  for (let i = planned.length; i >= 0; i--) {
    if (row.cost[i] < best[0]) best = [row.cost[i], row.links[i]];
  }
  const out = [];
  for (let k = best[1]; k; k = k.before) out.push(k);
  return out;
}

/**
 * Pone los minutos en directo sobre el horario previsto. Se empareja por línea y destino; si las dos fuentes
 * escriben distinto el destino, solo por línea (salvo con `sameDest`). Las llegadas que no encajan se añaden aparte.
 */
export function mergeLive(planned, live, minute, date, sameDest = false) {
  const here = live.filter((l) => l.minutes != null).map((l) => ({ ...l, at: minute + l.minutes })).sort((a, b) => a.at - b.at);
  const found = new Map(); // llegada: salida prevista
  const used = new Set();
  const match = (group) => {
    const groups = new Map();
    for (const l of here) if (!found.has(l)) groups.set(group(l), [...(groups.get(group(l)) ?? []), l]);
    for (const [k, list] of groups) {
      const near = planned.filter((p) => !used.has(p) && group(p) === k && p.at >= list[0].at - 25 && p.at <= list.at(-1).at + 10);
      for (const { l, p } of pair(near, list, minute, sameDest ? 4 : 10)) { found.set(l, p); used.add(p); }
    }
  };
  match((x) => `${x.line}|${x.dest}`);
  if (!sameDest) match((x) => x.line);
  return [...planned.filter((p) => !used.has(p)), ...here.map((l) => {
    const p = found.get(l);
    return { ...(p ? { ...p, planned: p.time, plannedAt: p.at } : { dest: l.dest, line: l.line, date: l.at < 1440 ? date : addDays(date, 1) }), at: l.at, time: hhmm(l.at), live: true, note: l.note };
  })].sort((a, b) => a.at - b.at);
}

/**
 * Paradas de una salida del tablero de `date`, con la hora de cada una: { stops: [{ name, at, time }], here } o null.
 * `at` se cuenta desde las 00:00 de `date`. Con retraso en directo se suma a las paradas que quedan.
 */
export async function stopsOf({ kind, id }, d, date) {
  const names = await json(`horarios/${kind}/paradas.json`);
  const due = d.plannedAt ?? d.at;
  let best = null;
  await Promise.all([-1, 0, 1].map(async (shift) => {
    const data = await tripsOf(kind, addDays(date, shift));
    if (!data) return;
    for (const [line, dest, ids, shapes, starts] of data.routes) {
      if (line !== d.line) continue;
      ids.forEach((n, here) => {
        if (data.stops[n] !== id || here === ids.length - 1) return; // en la última ya no se sube
        let start = shift * 1440;
        for (let i = 0; i < starts.length; i += 2) {
          start += starts[i];
          const hops = shapes[starts[i + 1]];
          const off = start + hops.slice(0, here).reduce((a, b) => a + b, 0) - due;
          // Una llegada en directo sin salida prevista a su lado se queda sin recorrido: mejor que enseñar otro.
          if (off || data.dest[dest] !== d.dest || best) continue;
          best = { start, hops, ids: ids.map((x) => data.stops[x]), here };
        }
      });
    }
  }));
  if (!best) return null;
  const nameOf = new Map(names.map((s) => [s[0], s[1]]));
  const late = d.at - due;
  let at = best.start;
  return {
    here: best.here,
    stops: best.ids.map((x, i) => {
      if (i) at += best.hops[i - 1];
      const shown = at + (i >= best.here ? late : 0);
      return { name: nameOf.get(x) ?? x, at: shown, time: hhmm(shown) };
    }),
  };
}

/** Próximas salidas de hoy, con el formato que usa el planificador. `live`: llegadas en directo, si las hay. */
export async function upcoming(id, live = []) {
  const { date, minute } = valenciaNow();
  const all = await departuresAround({ kind: 'metro', id }, date);
  return all && mergeLive(all, live, minute, date, true).filter((d) => d.at >= minute && d.at <= minute + 360)
    .map((d) => ({ line: d.line, dest: d.dest, time: d.time, minutes: d.at - minute, live: d.live, late: d.plannedAt == null ? 0 : d.at - d.plannedAt }));
}
