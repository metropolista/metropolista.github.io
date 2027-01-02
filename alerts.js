// Avisos que afectan a una parada o a un trayecto (cortes, desvíos y paradas suprimidas) y días en que cambia el servicio.
import { LIVE_API } from './sources.js';
import { trainsNow } from './tren.js';
import { byRoad } from './redes.js';
import { valenciaNow, addDays, dayDiff, json as file } from './timetable.js';
import { daysIn } from './fechas.js';
import { dayLabel } from './festivos.js';
import { tr, lang } from './i18n.js';

const EMT = 'https://www.emtvalencia.es/wp/wp-json/endpoint/estado-servicio';
const KEEP = 5 * 60000;
const kept = new Map(); // red: { p, until }

async function json(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}
// DOMParser no ejecuta nada ni carga imágenes: de los avisos solo se usa el texto.
const plain = (html) => new DOMParser().parseFromString(String(html ?? '').replace(/<\/(p|div|li|td|tr|h\d)>|<br\s*\/?>/gi, ' $&'), 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
const clock = (t) => t.padStart(5, '0');
const STRIKE = /huelga|servicios mínimos|\bparos\b/i;
const SERVICE = /huelga|servicios mínimos|\bparos\b|dispositivo especial/i;

function readEmt(list) {
  // Lo informativo (atención al público, recargas…) no cambia ningún viaje, salvo las huelgas y los dispositivos especiales.
  return list.filter((x) => x.clase === 'incidencia' || (x.clase === 'informacion' && SERVICE.test(JSON.stringify(x.contenido ?? '')))).map((x) => {
    const c = x.contenido?.find((k) => k.idioma === 'es') ?? x.contenido?.[0] ?? {};
    const mine = x.contenido?.find((k) => k.idioma === lang) ?? c; // lo que se enseña; las horas y paradas se leen del español
    const detail = plain(c.textoHTML);
    const from = String(x.f_inicioVigencia ?? '').slice(0, 10);
    const to = String(x.f_finVigencia ?? '').slice(0, 10);
    const between = detail.match(/entre las (\d{1,2}:\d\d) y las (\d{1,2}:\d\d)/i);
    const since = detail.match(/a partir de las (\d{1,2}:\d\d)/i);
    const title = plain(c.titulo);
    const info = x.clase !== 'incidencia';
    if (info && !SERVICE.test(title)) return {};
    return {
      kind: 'bus', info, strike: STRIKE.test(title), days: info ? daysIn(title, from) : [],
      title: plain(mine.titulo || c.titulo).replace(/\.$/, ''), detail: plain(mine.textoHTML || c.textoHTML), all: `${detail} ${plain(c.textoLargoHTML)}`, lines: x.lineas ?? [],
      from, to: to && to < from ? from : to, // algún aviso trae el final antes que el principio: vale el primer día
      hours: between ? [clock(between[1]), clock(between[2])] : since ? [clock(since[1]), ''] : null,
      url: /^https:\/\/www\.emtvalencia\.es\//.test(mine.urlEnlace || c.urlEnlace) ? mine.urlEnlace || c.urlEnlace : '',
    };
  }).filter((a) => a.title && a.from);
}
const ask = {
  bus: async () => readEmt(await json(EMT)),
  server: () => json(`${LIVE_API}/api/avisos${lang === 'es' ? '' : `?lang=${lang}`}`),
  metro: async () => (await load('server')).alerts.map((a) => ({ ...a, kind: 'metro', now: true, detail: '', url: `https://www.metrovalencia.es/${{ es: 'es/avisos-e-incidencias', ca: 'ca/avisos-i-incidencies', en: 'en/service-updates' }[lang]}/` })),
};
/** Renfe no pone título: sirve el principio del texto. */
function readRenfe(notices) {
  return (notices ?? []).map((n) => {
    const detail = (lang === 'ca' ? n.text.ca : n.text.es).replace(/^#/, '');
    const [first] = detail.match(/^.{20,}?[.:](?=\s|$)/) ?? [detail];
    const title = first.replace(/[.:]$/, '');
    // Que en fiestas cambie el horario ya lo dicen las horas del viaje: eso solo sale en la estación.
    return { kind: 'tren', now: true, routine: /festiv/i.test(n.text.es) && /horario/i.test(n.text.es) && !/huelga|suprim|cancel/i.test(n.text.es), lines: n.lines, title: title.length > 110 ? `${title.slice(0, 107).replace(/\s+\S*$/, '')}…` : title, detail, url: n.url, station: /accesib/i.test(n.text.es) ? n.text.es.match(/estación de ([^,.]+?)(?= para | por |[,.])/i)?.[1] : '' };
  });
}
ask.tren = async () => readRenfe((await trainsNow()).notices);
ask.amb = async () => []; // MetroBus solo publica sus avisos en PDF
const same = (a, b) => [a, b].map((s) => String(s).normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase()).reduce((x, y) => x.includes(y) || y.includes(x));
/** Un aviso de accesibilidad de una estación solo interesa a quien pasa por ella. */
const elsewhere = (a, names) => !!a.station && !names.some((n) => n && same(n, a.station));
/** Número de una línea tal como sale en los avisos. */
export const lineOf = (l) => (byRoad(l) ? l.slice(0, -4) : l);
function load(kind) {
  if (!(kept.get(kind)?.until > Date.now())) {
    const p = ask[kind]();
    p.catch(() => kept.delete(kind));
    kept.set(kind, { p, until: Date.now() + KEEP });
  }
  return kept.get(kind).p;
}

/** ¿Vigente ahora? Un horario que acaba de madrugada sigue el día siguiente. */
export function active(a, { date, minute }) {
  if (a.now) return true;
  const min = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
  const [start, end] = a.hours ?? [];
  const late = start && end && end < start;
  if (a.to && (late ? addDays(a.to, 1) : a.to) < date) return false;
  if (a.from > date) return false;
  if (a.to && date > a.to) return minute < min(end);
  return !(a.to === date && end && !late && minute >= min(end));
}
/** Los avisos de una parada, con las líneas suyas a las que afectan. */
export async function alertsFor(stop, now = valenciaNow()) {
  const mine = [...new Set(String(stop.lines ?? '').split(/,\s*/).filter(Boolean).map(lineOf))];
  return (await load(stop.kind)).filter((a) => !a.info && active(a, now)).flatMap((a) => {
    const lines = a.lines.length ? mine.filter((l) => a.lines.includes(l)) : mine;
    const here = stop.kind === 'bus' && new RegExp(`(^|\\D)${stop.id}(\\D|$)`).test(a.all) && /suprimid|fuera de servicio/i.test(a.all);
    if (!lines.length || elsewhere(a, [stop.name])) return [];
    // Las obras sin fecha de fin duran meses: solo interesan si nombran la parada.
    return a.now || a.to || here ? [{ ...a, lines, here, every: !a.lines.length }] : [];
  }).sort((a, b) => b.here - a.here);
}
export function when(a) {
  if (a.now) return tr`Ahora`;
  const { date } = valenciaNow();
  if (a.to !== a.from || a.from !== date) return '';
  return a.hours ? (a.hours[1] ? tr`Hoy de ${a.hours[0]} a ${a.hours[1]}` : tr`Hoy desde las ${a.hours[0]}`) : tr`Hoy`;
}

const minutes = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const MARGIN = 30; // un desvío «desde las 17:30» puede empezar algo antes o acabar algo después
/** ¿Coincide el aviso con un viaje? `start` y `end`, en minutos desde las 00:00 de `date`. */
function during(a, date, start, end) {
  const first = dayDiff(a.from, date) * 1440 + (a.hours ? minutes(a.hours[0]) - MARGIN : 0);
  const close = a.hours?.[1] ? minutes(a.hours[1]) + MARGIN + (a.hours[1] < a.hours[0] ? 1440 : 0) : 1440;
  const last = a.to ? dayDiff(a.to, date) * 1440 + close : Infinity;
  return start < last && end > first;
}
/**
 * Avisos que tocan a un viaje: los de sus líneas, mientras se hace. [{ ...aviso, lines, here }], primero los de sus paradas.
 * `at`: { date, minute } desde el que cuentan las horas del viaje. `later`: es para otra hora, así que lo de «ahora» no vale.
 */
export async function alertsForPlan(plan, at = valenciaNow(), later = false) {
  const rides = plan.legs.filter((l) => l.mode !== 'walk');
  const start = at.minute + (rides[0]?.dep ?? 0);
  const end = at.minute + (plan.arrive ?? 0);
  const kinds = [...new Set(rides.map((l) => l.mode))];
  // Si una red no responde se enseñan los avisos de la otra.
  const all = (await Promise.all(kinds.map((k) => load(k).catch(() => [])))).flat();
  return all.flatMap((a) => {
    if (a.info || a.routine || (a.now ? later : !during(a, at.date, start, end))) return [];
    const mine = rides.filter((l) => l.mode === a.kind);
    const own = [...new Set(mine.flatMap((l) => lineOf(String(l.line)).split('/')))];
    const lines = a.lines.length ? own.filter((l) => a.lines.includes(l)) : own;
    if (!lines.length || elsewhere(a, mine.flatMap((l) => [l.fromName, l.toName]))) return [];
    const ends = mine.flatMap((l) => [l.stopId, l.fromId, l.toId]).filter(Boolean);
    const shut = a.kind === 'bus' && /suprimid|fuera de servicio/i.test(a.all);
    const here = shut && ends.some((id) => new RegExp(`(^|\\D)${id}(\\D|$)`).test(a.all));
    // Una parada suprimida en la que ni se sube ni se baja no cambia el viaje, si se sabe cuál es.
    if (shut && !here && ends.length && /parada \d{2,4}\b/i.test(a.all)) return [];
    return a.now || a.to || here ? [{ ...a, lines, here, every: !a.lines.length }] : [];
  }).sort((a, b) => b.here - a.here);
}

const AHEAD = 14;
const MANY = 10; // líneas de bus desviadas a partir de las que un día cuenta como especial para todos
/**
 * Días en que el servicio no es el de siempre, desde `from`: [{ date, name, strike, items: [{ kind, text, title, url, when }] }].
 * El horario publicado ya recoge los festivos y las noches con servicio; las huelgas, Fallas y Nochevieja, no: eso sale de los avisos.
 */
export async function specialDays(from = valenciaNow().date, ahead = AHEAD) {
  const [metro, bus, news, notices] = await Promise.all([
    file('horarios/metro/especiales.json').catch(() => ({})), file('horarios/bus/especiales.json').catch(() => ({})),
    load('server').then((r) => r.news ?? [], () => []), load('bus').catch(() => []),
  ]);
  const out = [];
  for (let i = 0; i < ahead; i++) {
    const date = addDays(from, i);
    const day = date.slice(5);
    const items = [];
    const add = (kind, text, more) => items.push({ kind, text, title: '', url: '', when: '', ...more });
    // De cada cosa, solo la noticia más reciente.
    const said = news.filter((n) => n.days.includes(date)).filter((n, k, all) => all.findIndex((x) => x.kind === n.kind) === k);
    for (const n of said) {
      add('metro', n.kind === 'huelga' ? tr`Huelga en el metro: habrá menos trenes` : n.kind === 'fallas' ? tr`Metro: servicio especial de Fallas` : tr`Metro: servicio especial de Nochevieja`, { title: n.title, url: n.url, strike: n.kind === 'huelga', unsure: true });
    }
    if (!said.some((n) => n.kind === 'fallas') && day >= '03-15' && day <= '03-19') add('metro', tr`Metro: en Fallas suele cambiar el horario`, { unsure: true });
    const [m, b] = [metro[date] ?? {}, bus[date] ?? {}];
    if (m.festivo && b.festivo) add('both', tr`Metro y bus con horario de festivo`);
    else if (m.festivo) add('metro', tr`Metro con horario de festivo`);
    else if (b.festivo) add('bus', tr`Bus con horario de festivo`);
    // En Nochebuena y Nochevieja los buses de día se retiran antes, aunque los nocturnos salgan más: lo cuenta el aviso de la EMT.
    const late = b.noche && !['12-24', '12-31'].includes(day);
    if (m.noche && late) add('both', tr`Metro y bus hasta más tarde`);
    else if (m.noche) add('metro', tr`Metro hasta más tarde`);
    else if (late) add('bus', tr`Bus hasta más tarde`);
    for (const a of notices) {
      const covers = a.days.length ? a.days.includes(date) : a.to && a.from <= date && date <= a.to;
      // Un desvío de varias semanas ya no es un día especial.
      if (!covers || !(a.info || (a.lines.length >= MANY && dayDiff(a.to, a.from) < 7))) continue;
      const hours = a.hours ? (a.hours[1] ? tr`De ${a.hours[0]} a ${a.hours[1]}` : tr`Desde las ${a.hours[0]}`) : '';
      add('bus', a.strike ? tr`Huelga en el bus: habrá menos servicio` : a.info ? tr`Bus: servicio especial` : tr`${a.lines.length} líneas de bus desviadas`, { title: a.title, url: a.url, when: hours, strike: a.strike, unsure: a.strike });
    }
    if (items.length) out.push({ date, name: dayLabel(date), strike: items.some((x) => x.strike), items: items.sort((x, y) => !!y.strike - !!x.strike) });
  }
  return out;
}
