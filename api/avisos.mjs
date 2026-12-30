// Intermediario para Vercel: avisos de circulación de la web de Metrovalencia (cortes, desvíos y averías).
const SOURCE = 'https://www.metrovalencia.es/wp-content/themes/metrovalencia/functions/ajax-no-wp.php';
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const text = (s) => s.replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d || x ? String.fromCodePoint(d ? Number(d) : parseInt(x, 16)) : ENTITIES[n] ?? m))
  .replace(/\s+/g, ' ').trim();

/** Solo los de circulación. Sin líneas, el aviso es para toda la red. */
export function parse(html) {
  if (!/lista-avisos__item/.test(html)) throw new Error('Formato desconocido');
  return html.split(/<li class="lista-avisos__item/).slice(1).flatMap((part) => {
    if (/categoria-sin-incidencias/.test(part)) return [];
    const title = text(part.match(/class="aviso-title"[^>]*>([\s\S]*?)<\/h2>/)?.[1] ?? '');
    return title ? [{ title, lines: [...new Set([...part.matchAll(/linea linea-(\d+)/g)].map((m) => m[1]))] }] : [];
  });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://metropolista.github.io');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Solo lectura' });
  const lang = ['ca', 'en'].includes(req.query?.lang) ? req.query.lang : 'es';
  try {
    const r = await fetch(SOURCE, {
      method: 'POST',
      body: new URLSearchParams({ action: 'formularios_ajax', data: `action=comprobar-usuario&lang=${lang}` }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const alerts = parse(JSON.parse(await r.text()).htmlAlertasPrioritarias ?? '');
    // Compartido entre visitas: como mucho una consulta cada 2 minutos.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=120');
    return res.status(200).json({ alerts });
  } catch (e) {
    console.error(e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Metrovalencia no responde' });
  }
}
