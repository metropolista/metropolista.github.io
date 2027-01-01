// Intermediario para Vercel: lee las próximas llegadas de la web de Metrovalencia, que sí incluyen
// retrasos pero no se pueden consultar desde otra página. Solo admite números de estación.
const SOURCE = 'https://www.metrovalencia.es/wp-admin/admin-ajax.php';
const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
const text = (s) => s.replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d || x ? String.fromCodePoint(d ? Number(d) : parseInt(x, 16)) : ENTITIES[n] ?? m))
  .replace(/\s+/g, ' ').trim();

// La web de Metrovalencia llama «Benimaclet» al final de la línea 1, que es Bétera: las horas son las de los trenes a Bétera (visto el 1-1-2027).
const WRONG = { '1|Benimaclet': 'Bétera' };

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
    return [{ line, dest: WRONG[`${line}|${text(dest)}`] ?? text(dest), minutes: Number(h?.[1] ?? 0) * 60 + Number(m?.[1] ?? 0) }];
  });
}

const KEEP = 20000; // ms que vale una respuesta: como mucho una consulta por estación en ese tiempo
const SLOW = 3000; // en un grupo, lo que se espera a una estación lenta para no retrasar a las demás
const MAX = 12; // estaciones por grupo
const recent = new Map(); // estación: { at, deps }. Lo comparten las visitas: cada grupo distinto no vuelve a preguntar por las mismas

function ask(id) {
  const had = recent.get(id);
  if (had && Date.now() - had.at < KEEP) return had;
  const one = { at: Date.now(), deps: load(id) };
  recent.set(id, one);
  one.deps.catch((e) => {
    console.error(id, e);
    if (recent.get(id) === one) recent.delete(id);
  });
  return one;
}
async function load(id) {
  const r = await fetch(SOURCE, {
    method: 'POST',
    body: new URLSearchParams({ action: 'formularios_ajax', data: `action=info-estacion&id=${id}` }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return parse(JSON.parse(await r.text()).html ?? '');
}
/** Lo que le queda a la respuesta más antigua, para que la copia de Vercel no alargue la edad de los datos. */
const share = (asks) => `public, max-age=0, s-maxage=${Math.max(1, Math.floor((Math.min(...asks.map((x) => x.at)) + KEEP - Date.now()) / 1000))}`;

/**
 * `?id=10`: { deps }. `?ids=10,25`: { stations: { 10: { deps }, 25: { error } } }; la que tarda demasiado no sale y se puede pedir sola.
 * La primera forma la usan también las apps sin actualizar.
 */
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', 'https://metropolista.github.io');
  const id = String(req.query.id ?? '');
  const ids = [...new Set(String(req.query.ids ?? '').split(','))];
  const group = !id && ids.length <= MAX && ids.every((x) => /^\d{1,3}$/.test(x));
  if (req.method !== 'GET' || !(group || /^\d{1,3}$/.test(id))) return res.status(400).json({ error: 'Estación no válida' });
  if (group) {
    const asks = ids.map(ask);
    let timer;
    const late = new Promise((ok) => { timer = setTimeout(ok, SLOW, null); });
    const got = await Promise.all(asks.map((x) => Promise.race([x.deps.then((deps) => ({ deps }), () => ({ error: 'Metrovalencia no responde' })), late])));
    clearTimeout(timer);
    res.setHeader('Cache-Control', got.every((x) => x?.deps) ? share(asks) : 'no-store');
    return res.status(200).json({ stations: Object.fromEntries(ids.map((x, i) => [x, got[i]]).filter(([, x]) => x)) });
  }
  try {
    const one = ask(id);
    const deps = await one.deps;
    res.setHeader('Cache-Control', share([one]));
    return res.status(200).json({ deps });
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'Metrovalencia no responde' });
  }
}
