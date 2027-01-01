// Camino a pie por las calles, calculado en el móvil: la posición de la persona no sale de él.
// calles/<fila>_<columna>.json lo genera scripts/calles.py: [calles, escaleras] de un cuadro de 0,01 grados.
import { json } from './timetable.js';
import { metres } from './planner.js';

const CELL = 1000;
const unit = (v) => Math.round(v * 1e5);
const point = ([y, x]) => ({ lat: y / 1e5, lon: x / 1e5 });
const KX = Math.cos(39.5 * Math.PI / 180) * 1.112; // metros por unidad
const gap = (a, b) => Math.hypot((a[1] - b[1]) * KX, (a[0] - b[0]) * 1.112);

/** Punto de la línea `a`-`b` más cercano a `p`: { at, f, off }, en metros. */
function nearestOn(a, b, p) {
  const [dx, dy] = [(b[1] - a[1]) * KX, (b[0] - a[0]) * 1.112];
  const len = dx * dx + dy * dy;
  const f = len ? Math.min(1, Math.max(0, (((p[1] - a[1]) * KX) * dx + ((p[0] - a[0]) * 1.112) * dy) / len)) : 0;
  const at = [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1])];
  return { at, f, off: gap(at, p) };
}

/** Puntos de una línea guardada en enteros: el primero y las diferencias. */
export function unpack(run) {
  const out = [[run[0], run[1]]];
  for (let i = 2; i < run.length; i += 2) out.push([out.at(-1)[0] + run[i], out.at(-1)[1] + run[i + 1]]);
  return out;
}

async function graph(a, b, access) {
  const pad = 250; // unos 250 m alrededor, por si hay que rodear
  const range = (i) => [Math.min(a[i], b[i]) - pad, Math.max(a[i], b[i]) + pad].map((v) => Math.floor(v / CELL));
  const [[y0, y1], [x0, x1]] = [range(0), range(1)];
  const keys = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) keys.push(`${y}_${x}`);
  if (keys.length > 16) throw new Error('Demasiado lejos para ir andando');
  const lists = await Promise.all(keys.map((k) => json(`calles/${k}.json`).then(([streets, stairs]) => (access ? streets : [...streets, ...stairs]), () => [])));
  const nodes = new Map(); // 'y,x' → { c, to: [nodo] }
  const node = (c) => { const k = c.join(); if (!nodes.has(k)) nodes.set(k, { c, to: [] }); return nodes.get(k); };
  const edges = [];
  for (const run of lists.flat()) {
    unpack(run).reduce((c, d) => {
      const [m, n] = [node(c), node(d)];
      m.to.push(n);
      n.to.push(m);
      edges.push([m, n]);
      return d;
    });
  }
  return { nodes, edges };
}

/** Engancha un punto a la calle más cercana que forme parte de la red principal. */
function hook(edges, p) {
  let best = null;
  for (const [m, n] of edges) {
    if (!m.main) continue;
    const near = nearestOn(m.c, n.c, p);
    if (!best || near.off < best.off) best = { ...near, m, n };
  }
  return best;
}
/** Marca el trozo de red más grande: así no se acaba en un patio o un andén sin conexión. */
function markMain({ nodes }) {
  let most = [];
  const seen = new Set();
  for (const s of nodes.values()) {
    if (seen.has(s)) continue;
    const part = [s];
    seen.add(s);
    for (const n of part) for (const t of n.to) if (!seen.has(t)) { seen.add(t); part.push(t); }
    if (part.length > most.length) most = part;
  }
  most.forEach((n) => { n.main = true; });
}

/** { points, metres } del camino andando entre dos puntos, o una línea recta con `straight` si no se conocen las calles. Con `access`, sin escaleras. */
export async function walkPath(from, to, access = false) {
  const [a, b] = [from, to].map((p) => [unit(p.lat), unit(p.lon)]);
  const plain = { points: [from, to].map(({ lat, lon }) => ({ lat, lon })), metres: metres(from, to), straight: true };
  try {
    const g = await graph(a, b, access);
    markMain(g);
    const [s, t] = [hook(g.edges, a), hook(g.edges, b)];
    if (!s || !t || s.off > 150 || t.off > 150) return plain;
    const start = { c: s.at, to: [s.m, s.n] };
    const end = { c: t.at, to: [] };
    const extra = new Map([[t.m, end], [t.n, end]]);
    if (s.m === t.m && s.n === t.n) start.to.push(end);
    const cost = new Map([[start, 0]]);
    const prev = new Map();
    const heap = [[gap(start.c, end.c), start]];
    const done = new Set();
    const push = (x) => { let i = heap.push(x) - 1; while (i) { const up = (i - 1) >> 1; if (heap[up][0] <= x[0]) break; heap[i] = heap[up]; i = up; } heap[i] = x; };
    const pop = () => {
      const top = heap[0];
      const x = heap.pop();
      if (heap.length) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= heap.length) break; if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++; if (heap[k][0] >= x[0]) break; heap[i] = heap[k]; i = k; } heap[i] = x; }
      return top;
    };
    while (heap.length) {
      const [, n] = pop();
      if (n === end) break;
      if (done.has(n)) continue;
      done.add(n);
      for (const m of extra.has(n) ? [...n.to, extra.get(n)] : n.to) {
        const c = cost.get(n) + gap(n.c, m.c);
        if (c < (cost.get(m) ?? Infinity)) { cost.set(m, c); prev.set(m, n); push([c + gap(m.c, end.c), m]); }
      }
    }
    if (!prev.has(end)) return plain;
    const line = [];
    for (let n = end; n; n = prev.get(n)) line.unshift(n.c);
    return { points: [plain.points[0], ...line.map(point), plain.points[1]], metres: Math.round(cost.get(end) + s.off + t.off) };
  } catch { return plain; }
}

/** Dónde cae un punto en un camino: { i, at, off, left }, con los metros que faltan hasta el final. */
export function along(points, p) {
  const c = points.map(({ lat, lon }) => [lat * 1e5, lon * 1e5]);
  const q = [p.lat * 1e5, p.lon * 1e5];
  let best = null;
  for (let i = 0; i < c.length - 1; i++) {
    const near = nearestOn(c[i], c[i + 1], q);
    if (!best || near.off < best.off) best = { i, off: near.off, c: near.at };
  }
  let left = gap(best.c, c[best.i + 1]);
  for (let i = best.i + 1; i < c.length - 1; i++) left += gap(c[i], c[i + 1]);
  return { i: best.i, at: point(best.c), off: best.off, left: Math.round(left) };
}
