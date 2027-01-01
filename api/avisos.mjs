// Intermediario para Vercel: avisos de circulación de la web de Metrovalencia (cortes, desvíos y averías), ascensores averiados
// y noticias de huelgas, Fallas y Nochevieja, con los días que afectan.
import { daysIn } from '../fechas.js';
import { addDays, valenciaNow } from '../timetable.js';

const SOURCE = 'https://www.metrovalencia.es/wp-content/themes/metrovalencia/functions/ajax-no-wp.php';
const LIFTS = 'https://www.metrovalencia.es/es/avisos-e-incidencias/';
const NEWS = (lang) => `https://www.metrovalencia.es/${lang === 'ca' ? 'ca' : 'es'}/feed`; // en inglés no publican noticias
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const text = (s) => s.replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d || x ? String.fromCodePoint(d ? Number(d) : parseInt(x, 16)) : ENTITIES[n] ?? m))
  .replace(/\s+/g, ' ').trim();

/** Averías de accesibilidad por estación: [{ id, text }]. */
export function parseLifts(html) {
  if (!/Avisos de accesibilidad/.test(html)) throw new Error('Formato desconocido');
  return html.split(/js-acciones-estacion" data-estacion="/).slice(1).flatMap((part) => {
    const detail = text(part.match(/class="nombre-estacion[^>]*>([\s\S]*?)<\/div>/)?.[1] ?? '');
    return detail ? [{ id: part.match(/^\d+/)[0], text: detail }] : [];
  });
}

/** Solo los de circulación. Sin líneas, el aviso es para toda la red. */
export function parse(html) {
  if (!/lista-avisos__item/.test(html)) throw new Error('Formato desconocido');
  return html.split(/<li class="lista-avisos__item/).slice(1).flatMap((part) => {
    if (/categoria-sin-incidencias/.test(part)) return [];
    const title = text(part.match(/class="aviso-title"[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? '');
    return title ? [{ title, lines: [...new Set([...part.matchAll(/linea linea-(\d+)/g)].map((m) => m[1]))] }] : [];
  });
}

const STRIKE = /huelga|\bvaga\b|servicios m[ií]nimos|servicis mínims|\bparos\b|aturades/i;
const OFF = /desconvoca/i;
/** Noticias que cambian el servicio de todos: { title, url, kind: 'huelga' | 'fallas' | 'nochevieja', days }. Ferias y partidos no salen. */
export function parseNews(xml, today) {
  if (!/<rss/.test(xml)) throw new Error('Formato desconocido');
  const field = (item, tag) => text((item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? '').replace(/<!\[CDATA\[|\]\]>/g, ''));
  const items = xml.split('<item>').slice(1).map((item) => {
    const title = field(item, 'title');
    const when = new Date(field(item, 'pubDate'));
    const kind = /alacant|alicante/i.test(title) ? '' : STRIKE.test(title) ? 'huelga' : /\b(fallas|falles)\b/i.test(title) && /especial|ininterrump/i.test(title) && !/\bha \w+(ado|at|ido|it)\b/i.test(title) ? 'fallas' : /nochevieja|cap d.any/i.test(title) ? 'nochevieja' : '';
    if (!kind || Number.isNaN(when.getTime())) return null;
    const said = valenciaNow(when).date;
    const year = Number(said.slice(0, 4));
    const inTitle = daysIn(title, said);
    // Si no dice cuándo, vale para el día en que se publica y el siguiente.
    const days = kind === 'nochevieja' ? [`${year}-12-31`]
      : inTitle.length ? inTitle : [daysIn(field(item, 'content:encoded').slice(0, 900), said), [said, addDays(said, 1)]].find((d) => d.length);
    const url = field(item, 'link');
    return { title, url: /^https:\/\/www\.metrovalencia\.es\//.test(url) ? url : '', kind, days, said };
  }).filter(Boolean);
  const off = items.filter((x) => OFF.test(x.title)).map((x) => x.said).sort().at(-1) ?? ''; // una huelga desconvocada anula las anunciadas antes
  return items.filter((x) => !OFF.test(x.title) && !(x.kind === 'huelga' && x.said <= off) && x.days.at(-1) >= today)
    .map(({ said, ...x }) => x);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://metropolista.github.io');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Solo lectura' });
  const lang = ['ca', 'en'].includes(req.query?.lang) ? req.query.lang : 'es';
  try {
    // Si falla solo esta, `lifts` es null: no se sabe, que no es lo mismo que no haber averías.
    const lifts = fetch(LIFTS, { signal: AbortSignal.timeout(8000) }).then((x) => (x.ok ? x.text() : Promise.reject(new Error(`HTTP ${x.status}`)))).then(parseLifts).catch(() => null);
    const news = fetch(NEWS(lang), { signal: AbortSignal.timeout(8000) }).then((x) => (x.ok ? x.text() : Promise.reject(new Error(`HTTP ${x.status}`)))).then((x) => parseNews(x, valenciaNow().date)).catch((e) => { console.error(e); return null; });
    const r = await fetch(SOURCE, {
      method: 'POST',
      body: new URLSearchParams({ action: 'formularios_ajax', data: `action=comprobar-usuario&lang=${lang}` }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const alerts = parse(JSON.parse(await r.text()).htmlAlertasPrioritarias ?? '');
    // Compartido entre visitas: como mucho una consulta cada 2 minutos.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=120');
    return res.status(200).json({ alerts, lifts: await lifts, news: await news });
  } catch (e) {
    console.error(e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Metrovalencia no responde' });
  }
}
