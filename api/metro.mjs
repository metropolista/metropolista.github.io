// Intermediario para Vercel: lee las próximas llegadas de la web de Metrovalencia, que sí incluyen
// retrasos pero no se pueden consultar desde otra página. Solo admite números de estación.
const SOURCE = 'https://www.metrovalencia.es/wp-admin/admin-ajax.php';
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const text = (s) => s.replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d || x ? String.fromCodePoint(d ? Number(d) : parseInt(x, 16)) : ENTITIES[n] ?? m))
  .replace(/\s+/g, ' ').trim();

export function parse(html) {
  if (!/Tiempos de llegada|item--proximos/.test(html)) throw new Error('Formato desconocido');
  return html.split('item--proximos').slice(1).flatMap((part) => {
    const line = part.match(/linea-(\d+)/)?.[1];
    const dest = part.match(/class="nombre-estacion">([\s\S]*?)<\/div>/)?.[1];
    const wait = text(part.match(/class="minutos[^"]*">([\s\S]*?)<\/span>/)?.[1] ?? '');
    const h = wait.match(/(\d+) h/);
    const m = wait.match(/(\d+) min/);
    // «1 h», sin minutos, es «una hora o algo más»: no da la hora del tren, y el horario previsto ya lo tiene.
    if (!line || !dest || !m) return [];
    return [{ line, dest: text(dest), minutes: Number(h?.[1] ?? 0) * 60 + Number(m?.[1] ?? 0) }];
  });
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://metropolista.github.io');
  const id = String(req.query.id ?? '');
  if (req.method !== 'GET' || !/^\d{1,3}$/.test(id)) return res.status(400).json({ error: 'Estación no válida' });
  try {
    const r = await fetch(SOURCE, {
      method: 'POST',
      body: new URLSearchParams({ action: 'formularios_ajax', data: `action=info-estacion&id=${id}` }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const deps = parse(JSON.parse(await r.text()).html ?? '');
    // Compartido entre visitas: como mucho una consulta por estación cada 20 s.
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20');
    return res.status(200).json({ deps });
  } catch (e) {
    console.error(id, e);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Metrovalencia no responde' });
  }
}
