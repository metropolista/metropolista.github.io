// Avisos que afectan a una parada: cortes, desvíos y paradas suprimidas vigentes ahora.
import { LIVE_API } from './sources.js';
import { valenciaNow, addDays } from './timetable.js';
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

function readEmt(list) {
  return list.filter((x) => x.clase === 'incidencia').map((x) => {
    const c = x.contenido?.find((k) => k.idioma === 'es') ?? x.contenido?.[0] ?? {};
    const mine = x.contenido?.find((k) => k.idioma === lang) ?? c; // lo que se enseña; las horas y paradas se leen del español
    const detail = plain(c.textoHTML);
    const from = String(x.f_inicioVigencia ?? '').slice(0, 10);
    const to = String(x.f_finVigencia ?? '').slice(0, 10);
    const between = detail.match(/entre las (\d{1,2}:\d\d) y las (\d{1,2}:\d\d)/i);
    const since = detail.match(/a partir de las (\d{1,2}:\d\d)/i);
    return {
      title: plain(mine.titulo || c.titulo).replace(/\.$/, ''), detail: plain(mine.textoHTML || c.textoHTML), all: `${detail} ${plain(c.textoLargoHTML)}`, lines: x.lineas ?? [],
      from, to: to && to < from ? from : to, // algún aviso trae el final antes que el principio: vale el primer día
      hours: between ? [clock(between[1]), clock(between[2])] : since ? [clock(since[1]), ''] : null,
      url: /^https:\/\/www\.emtvalencia\.es\//.test(mine.urlEnlace || c.urlEnlace) ? mine.urlEnlace || c.urlEnlace : '',
    };
  }).filter((a) => a.title && a.from);
}
const ask = {
  bus: async () => readEmt(await json(EMT)),
  metro: async () => (await json(`${LIVE_API}/api/avisos${lang === 'es' ? '' : `?lang=${lang}`}`)).alerts.map((a) => ({ ...a, now: true, detail: '', url: `https://www.metrovalencia.es/${{ es: 'es/avisos-e-incidencias', ca: 'ca/avisos-i-incidencies', en: 'en/service-updates' }[lang]}/` })),
};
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
  const mine = String(stop.lines ?? '').split(/,\s*/).filter(Boolean);
  return (await load(stop.kind)).filter((a) => active(a, now)).flatMap((a) => {
    const lines = a.lines.length ? mine.filter((l) => a.lines.includes(l)) : mine;
    const here = stop.kind === 'bus' && new RegExp(`(^|\\D)${stop.id}(\\D|$)`).test(a.all) && /suprimid|fuera de servicio/i.test(a.all);
    if (!lines.length) return [];
    // Las obras sin fecha de fin duran meses: solo interesan si nombran la parada.
    return a.now || a.to || here ? [{ ...a, lines, here }] : [];
  }).sort((a, b) => b.here - a.here);
}
export function when(a) {
  if (a.now) return tr`Ahora`;
  const { date } = valenciaNow();
  if (a.to !== a.from || a.from !== date) return '';
  return a.hours ? (a.hours[1] ? tr`Hoy de ${a.hours[0]} a ${a.hours[1]}` : tr`Hoy desde las ${a.hours[0]}`) : tr`Hoy`;
}
