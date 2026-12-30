// Coloca los nombres del plano: los más importantes primero y todos los que quepan sin taparse. Medidas en píxeles de pantalla.
const TURN = Math.PI / 4;
/** Recuadro de un nombre a un lado de la estación: ángulo y esquina, medidos desde ella. `r`: radio del punto. */
const SIDES = {
  right: (r, w, h) => [0, r + 4, -h / 2, 'start'],
  left: (r, w, h) => [0, -r - 4 - w, -h / 2, 'end'],
  above: (r, w, h) => [0, -w / 2, -r - 2 - h, 'middle'],
  below: (r, w) => [0, -w / 2, r + 2, 'middle'],
  aboveRight: (r, w, h) => [0, r * 0.5 + 2, -r - 1 - h, 'start'],
  belowRight: (r) => [0, r * 0.5 + 2, r + 1, 'start'],
  belowLeft: (r, w) => [0, -r * 0.5 - 2 - w, r + 1, 'end'],
  aboveLeft: (r, w, h) => [0, -r * 0.5 - 2 - w, -r - 1 - h, 'end'],
  upRight: (r, w, h) => [-TURN, r + 4, -h / 2, 'start'],
  downLeft: (r, w, h) => [-TURN, -r - 4 - w, -h / 2, 'end'],
  downRight: (r, w, h) => [TURN, r + 4, -h / 2, 'start'],
};
const rect = (x, y, [turn, lx, ly, anchor], w, h) => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const out = (u, v) => [x + u * c - v * s, y + u * s + v * c];
  return { x, y, c, s, turn, lx, ly, w, h, anchor, corners: [out(lx, ly), out(lx + w, ly), out(lx + w, ly + h), out(lx, ly + h)], mid: out(lx + w / 2, ly + h / 2), reach: Math.hypot(w, h) / 2 };
};
const local = (b, [px, py]) => [(px - b.x) * b.c + (py - b.y) * b.s - b.lx, -(px - b.x) * b.s + (py - b.y) * b.c - b.ly];
const apart = (b, pts) => {
  const p = pts.map((q) => local(b, q));
  return p.every(([u]) => u <= 0) || p.every(([u]) => u >= b.w) || p.every(([, v]) => v <= 0) || p.every(([, v]) => v >= b.h);
};
const clash = (a, b) => Math.hypot(a.mid[0] - b.mid[0], a.mid[1] - b.mid[1]) < a.reach + b.reach && !apart(a, b.corners) && !apart(b, a.corners);
const onDot = (b, d) => {
  if (Math.hypot(b.mid[0] - d.x, b.mid[1] - d.y) > b.reach + d.r) return false;
  const [u, v] = local(b, [d.x, d.y]);
  return Math.hypot(u - Math.max(0, Math.min(b.w, u)), v - Math.max(0, Math.min(b.h, v))) < d.r;
};
const inside = (b, f) => !f || b.corners.every(([x, y]) => x >= f.x && x <= f.x2 && y >= f.y && y <= f.y2);
/** ¿Pasa el tramo por el recuadro? */
const onLine = (b, { a, z, half }) => {
  if (Math.min(a[0], z[0]) - half > b.mid[0] + b.reach || Math.max(a[0], z[0]) + half < b.mid[0] - b.reach || Math.min(a[1], z[1]) - half > b.mid[1] + b.reach || Math.max(a[1], z[1]) + half < b.mid[1] - b.reach) return false;
  const [p, q] = [local(b, a), local(b, z)];
  let [from, to] = [0, 1];
  for (const [i, max] of [[0, b.w], [1, b.h]]) {
    const d = q[i] - p[i];
    const [lo, hi] = [-half - p[i], max + half - p[i]];
    if (Math.abs(d) < 1e-6) { if (lo >= 0 || hi <= 0) return false; continue; }
    from = Math.max(from, Math.min(lo / d, hi / d));
    to = Math.min(to, Math.max(lo / d, hi / d));
  }
  return from < to;
};

/**
 * `stations`: por orden de importancia, [{ id, x, y, r, side, w, h, must, extra }]. `must`: si no hay hueco limpio puede pisar una línea.
 * `extra`: [ancho, alto] de sus números de línea, o null. `lines`: tramos { a, z, half }.
 * `frame`: { x, y, x2, y2 }, de donde no pueden salirse, o null.
 * Devuelve Map de id a { box, extra }: recuadros del nombre y de los números (null si no caben).
 */
export function placeLabels(stations, lines, frame) {
  const taken = [];
  const out = new Map();
  // Aire entre un nombre y el siguiente.
  const keep = (b) => taken.push(rect(b.x, b.y, [b.turn, b.lx - 4, b.ly, b.anchor], b.w + 8, b.h));
  const free = (b, self, cross, dots = stations) => inside(b, frame) && !taken.some((t) => clash(b, t)) && !dots.some((d) => d !== self && onDot(b, d)) && (cross || !lines.some((l) => onLine(b, l)));
  /** Un nombre encima o debajo no puede quedar más cerca de otra estación que de la suya. */
  const own = (b, s, dots = stations) => {
    if (b.turn || (b.ly < 0 && b.ly + b.h > 0)) return true;
    const far = (d) => Math.hypot(b.mid[0] - d.x, b.mid[1] - d.y);
    return !dots.some((d) => d !== s && far(d) <= far(s));
  };
  /** Sitio para los números de línea, junto al nombre; null si no hay. */
  const extraFor = (s, box) => {
    const [w, h] = s.extra;
    const x = { start: box.lx, end: box.lx + box.w - w, middle: box.lx + (box.w - w) / 2 }[box.anchor];
    const rows = [[x, box.ly + box.h], [x, box.ly - h]];
    if (box.ly + box.h <= 0) rows.reverse(); // el nombre está encima: los números, más arriba
    rows.push(box.anchor === 'end' ? [box.lx - w - 3, box.ly + (box.h - h) / 2] : [box.lx + box.w + 3, box.ly + (box.h - h) / 2]);
    return rows.map(([lx, ly]) => rect(s.x, s.y, [box.turn, lx, ly, box.anchor], w, h)).find((b) => !onDot(b, s) && free(b, s, false)) ?? null;
  };
  const main = stations.filter((s) => s.must);
  for (const s of stations) {
    // En las filas de estaciones, unos nombres en diagonal hacia arriba y otros hacia abajo.
    const sides = [...new Set([s.side, ...({ downLeft: ['upRight'], upRight: ['downLeft'], downRight: ['upRight'] }[s.side] ?? []), ...Object.keys(SIDES)])];
    const all = sides.map((side) => rect(s.x, s.y, SIDES[side](s.r, s.w, s.h), s.w, s.h));
    const boxes = all.filter((b) => own(b, s, s.must ? main : stations));
    const clean = boxes.filter((b) => free(b, s, false));
    let some = clean;
    if (!some.length && s.must) some = boxes.filter((b) => free(b, s, true));
    // Una importante no se queda sin nombre por estaciones menores que tenga al lado.
    if (!some.length && s.must) some = all.filter((b) => own(b, s, main) && free(b, s, true, main));
    // En las importantes se prefiere un lado donde quepan también los números.
    const box = (s.must && s.extra && (some.find((b) => extraFor(s, b)) ?? boxes.find((b) => !b.turn && free(b, s, true) && extraFor(s, b)))) || some[0];
    if (!box) continue;
    out.set(s.id, { box, extra: null });
    keep(box);
    if (s.must) number(s);
  }
  for (const s of stations) if (!s.must) number(s); // después de todos los nombres
  function number(s) {
    const got = out.get(s.id);
    if (!got || !s.extra) return;
    const mine = taken.findIndex((t) => t.x === s.x && t.y === s.y);
    const [name] = taken.splice(mine, 1);
    got.extra = extraFor(s, got.box);
    taken.push(name);
    if (got.extra) keep(got.extra);
  }
  return out;
}
