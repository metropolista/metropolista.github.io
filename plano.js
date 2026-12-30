// Plano esquemático del metro y el tranvía, dibujado para la app a partir de las estaciones y líneas del GTFS.
// No copia el plano oficial: las posiciones de aquí abajo son propias. Unidades del dibujo, con la y hacia abajo.
import { placeLabels } from './rotulos.js';
import { loadZones } from './zones.js';
import { tr } from './i18n.js';

const W = 8; // separación entre líneas que van juntas
const pos = {}; // estación: { x, y, label }
/** Coloca estaciones seguidas desde un punto. `label`: lado del nombre. */
function run(ids, x, y, dx, dy, label) {
  ids.split(' ').forEach((id, i) => { pos[id] = { x: x + dx * i, y: y + dy * i, label }; });
}
run('182', 34, 900, 0, 0, 'below');
run('181 180 179 178 177 76 75 74 73', 124, 900, 44, 0, 'downLeft');
run('183 184 188 185 186', 84, 820, 0, -34, 'right');
run('25', 520, 900, 0, 0, 'belowLeft');
run('71', 660, 900, 0, 0, 'belowLeft');
run('70', 750, 900, 0, 0, 'above');
run('69', 830, 900, 0, 0, 'aboveRight');
run('120 121 122', 890, 900, 44, 0, 'downLeft');
run('123', 1030, 900, 0, 0, 'below');
run('24', 520, 950, 0, 0, 'right');
run('23 22 21 78 20 19 18 17', 520, 1000, 0, 32, 'right');
run('16 15 14 13 12 11 10 9 8 7 6 5 4 3 2 1', 520, 1262, 0, 28, 'right');
run('107', 470, 1274, 0, 0, 'left');
run('108', 636, 980, 0, 0, 'below');
run('26 27 28', 480, 860, -40, -40, 'left');
run('29', 400, 570, 0, 0, 'belowLeft');
run('40', 285, 570, 0, 0, 'above');
run('41 42 43 44 77 45 198 46 47 65 48 49 50 119 51 52 53 54', 180, 520, 0, -28, 'left');
run('30 31 32 33 34 35 36 37 38 39', 556, 490, 0, -30, 'right');
run('105 104 103 102 110', 400, 525, 0, -28, 'left');
run('111 112 113 114', 400, 385, 0, -28, 'left');
run('115', 424, 366, 0, 0, 'right');
run('55', 440, 640, 0, 0, 'right');
run('80', 440, 672, 0, 0, 'right');
run('81', 466, 710, 0, 0, 'belowLeft');
run('82 83 84 85 86', 498, 740, 40, 0, 'upRight');
run('87', 692, 740, 0, 0, 'below');
run('88', 786, 740, 0, 0, 'below');
run('128 129 130 131 132', 740, 655, 0, -32, 'left');
run('67', 830, 740, 0, 0, 'belowRight');
run('90 91 92 93 94 95', 884, 740, 44, 0, 'upRight');
run('99', 1130, 790, 0, 0, 'left');
run('98', 1130, 825, 0, 0, 'left');
run('127', 1130, 862, 0, 0, 'left');
run('96', 1196, 785, 0, 0, 'right');
run('97', 1196, 815, 0, 0, 'right');
run('124 125', 1070, 900, 40, 0, 'downRight');
run('126', 1200, 900, 0, 0, 'right');
run('68', 830, 830, 0, 0, 'right');
run('66', 830, 652, 0, 0, 'right');
run('79 56 57 58 59 60 61 62 63 64', 830, 608, 0, -30, 'right');
run('190 191 192 193 194 195 196 197', 690, 1040, 36, 36, 'right');

// Tramos: líneas de izquierda a derecha en el sentido de la marcha, y por dónde van. Un par [x, y] es una curva.
const STROKES = [
  ['3 5', ['182', '181']],
  ['9', ['186', '185', '188', '184', '183', [84, 860], '181']],
  ['9 3 5', ['181', '180', '179', '178', '177', '76', '75', '74', '73', '25', '71', '70']],
  ['9 3 5 7', ['70', '69']],
  ['9 3', ['69', '68', '67', '66', '79', '56']],
  ['3', ['56', '57', '58', '59', '60', '61', '62', '63', '64']],
  ['5 7', ['69', '120', '121', '122', '123']],
  ['1', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15', '16', '17']],
  ['2 7', ['107', '17']],
  ['2 1 7', ['17', '18', '19', '20', '78', '21', '22', '23']],
  ['2 1', ['23', '24', '25', '26', '27', '28', [400, 770], '29']],
  ['7', ['23', [540, 980], '108', [670, 980], '70']],
  ['2', ['29', '40', [210, 570], [180, 540], '41', '42', '43', '44', '77', '45', '198', '46', '47', '65', '48', '49', '50', '119', '51', '52', '53', '54']],
  ['1', ['29', [516, 570], [556, 530], '30', '31', '32', '33', '34', '35', '36', '37', '38', '39']],
  ['4', ['29', '105', '104', '103', '102', '110', '111', '112', '113', '114']],
  ['4', ['110', [424, 389], '115']],
  ['4', ['29', [440, 610], '55', '80', [440, 684], '81', [496, 740], '82', '83', '84', '85', '86', '87', '88']],
  ['6', ['132', '131', '130', '129', '128', [740, 710], [770, 740], '88']],
  ['6 4', ['88', '67', '90', '91', '92', '93', '94', '95']],
  ['6 4', ['95', [1116, 740], [1130, 754], '99', '98']],
  ['6 4', ['95', [1176, 740], [1196, 760], '96', '97']],
  ['4', ['97', [1186, 825], '98']],
  ['6', ['97', [1196, 842], [1176, 862], '127']],
  ['6', ['98', '127', [1130, 880], '125']],
  ['8 6', ['125', '124', '123']],
  ['8', ['126', '125']],
  ['10', ['190', '191', '192', '193', '194', '195', '196', '197']],
];
const WALKS = [['190', '71'], ['190', '108']]; // cambios andando
const SPLIT = { 115: ['Ll. Llarga -', 'Terramelar'], 130: ['Estadi Ciutat', 'de València'], 68: ['Facultats -', 'Manuel Broseta'] };
const HUBS = new Set(['25', '29', '67', '69', '70', '88', '123']); // donde se cambia de línea
export const PLACED = pos;
export const EDGES = new Set(STROKES.flatMap(([lines, path]) => {
  const ids = path.filter((p) => typeof p === 'string');
  return lines.split(' ').flatMap((l) => ids.slice(1).map((id, i) => `${l}:${[ids[i], id].sort().join('-')}`));
}));

const at = (p) => (typeof p === 'string' ? [pos[p].x, pos[p].y] : p);
const right = ([ax, ay], [bx, by]) => { const d = Math.hypot(bx - ax, by - ay); return [-(by - ay) / d, (bx - ax) / d]; };
/** El mismo recorrido, desplazado `o` hacia la derecha de la marcha. */
function shifted(points, o) {
  return points.map((p, i) => {
    const a = i ? right(points[i - 1], p) : null;
    const b = i < points.length - 1 ? right(p, points[i + 1]) : null;
    if (!a || !b) { const n = a ?? b; return [p[0] + n[0] * o, p[1] + n[1] * o]; }
    const k = o / (1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k];
  });
}

const SVG = 'http://www.w3.org/2000/svg';
const node = (tag, attrs = {}, text) => {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
};
export function createPlan({ box, el, btn, badge, open, guide }) {
  let svg = null;
  let stage = null;
  let view = null; // { x, y, k }: esquina del dibujo y píxeles por unidad
  const chosen = new Set(); // líneas a la vista; ninguna: todas
  let zonesOn = false;
  const bounds = { x: -110, y: 10, w: 1540, h: 1700 };
  let places = []; // estaciones dibujadas: { id, x, y, r, side, parts, zone, lines, g, text, nums }
  let segments = []; // tramos dibujados: { l, a, z }
  let laid = ''; // con qué escala y líneas se colocaron los nombres
  let moving = 0; // animación en curso
  let touched = false; // movido a mano desde que se encajó

  const size = () => [stage.clientWidth, stage.clientHeight];
  let before = [0, 0]; // tamaño con el que se dibujó por última vez
  const whole = () => { const [w, h] = size(); return Math.min(w / bounds.w, h / bounds.h); };
  /** El plano llena la pantalla hasta el menú. */
  function tall() {
    stage.style.height = `${Math.max(280, innerHeight - stage.getBoundingClientRect().top - scrollY - document.querySelector('nav').offsetHeight - 10)}px`;
  }
  function apply() {
    const [w, h] = before = size();
    view.k = Math.min(3, Math.max(whole(), view.k));
    // Siempre queda algo de plano a la vista: el centro no sale del dibujo.
    view.x = Math.min(bounds.x + bounds.w, Math.max(bounds.x, view.x + w / view.k / 2)) - w / view.k / 2;
    view.y = Math.min(bounds.y + bounds.h, Math.max(bounds.y, view.y + h / view.k / 2)) - h / view.k / 2;
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${w / view.k} ${h / view.k}`);
    svg.classList.toggle('far', view.k < 0.55);
    label();
  }

  /* Nombres: se colocan de nuevo cuando cambia la escala lo bastante, no al arrastrar, para que no bailen. */
  const STEP = Math.log(1.1);
  const stepOf = (k) => Math.exp(Math.round(Math.log(k) / STEP) * STEP);
  const ruler = document.createElement('canvas').getContext('2d');
  const widths = new Map();
  const wide = (text, bold) => {
    const id = `${bold ? 'b' : ''}${text}`;
    if (!widths.has(id)) {
      ruler.font = `${bold ? 700 : 400} 100px ${getComputedStyle(document.body).fontFamily}`;
      widths.set(id, ruler.measureText(text).width / 100);
    }
    return widths.get(id);
  };
  const on = (list) => !chosen.size || list.some((l) => chosen.has(l));
  // La 56 solo es final de la 9: con todas las líneas a la vista no destaca.
  /** Cambios de línea primero, por número de líneas; luego los finales de línea y, al final, el resto. */
  const rank = (p) => (HUBS.has(p.id) ? 100 + p.lines.length : p.ends.some((l) => (chosen.size ? chosen.has(l) : p.id !== '56')) ? 50 : 0);
  function arrange(k) {
    const font = Math.min(15, 11.5 + k * 2.5);
    const items = places.filter((p) => on(p.lines)).map((p) => {
      const r = rank(p);
      const zone = zonesOn && p.zone ? ` ${p.zone}` : '';
      const rows = p.parts.map((t, i) => wide(t, r > 0) + (zone && i === p.parts.length - 1 ? wide(zone, true) : 0));
      // Al acercarse salen los números de línea: primero donde se cambia, luego donde pasan varias y después en todas.
      const nums = (k > 1.2 && !chosen.size) || (k > 0.85 && p.lines.length > 1) || (HUBS.has(p.id) && (chosen.size || k > 0.5));
      return { p, rank: r, id: p.id, x: p.x * k, y: p.y * k, r: Math.max(3, p.r * k), side: p.side, w: Math.max(...rows) * font + 2, h: p.parts.length * font * 1.12, must: r > 0, extra: nums ? [p.lines.length * 18, 19] : null };
    }).sort((a, b) => b.rank - a.rank);
    const lines = segments.filter((s) => on([s.l])).map((s) => ({ a: s.a.map((n) => n * k), z: s.z.map((n) => n * k), half: 3.3 * k }));
    return { font, items, got: placeLabels(items, lines, touched || !frame ? null : { x: frame.x * k, y: frame.y * k, x2: frame.x2 * k, y2: frame.y2 * k }) };
  }
  function label() {
    const k = stepOf(view.k);
    const id = `${k}|${[...chosen]}|${zonesOn}|${touched ? '' : [frame.x, frame.x2]}`;
    if (touched && laid.startsWith(`${k}|${[...chosen]}|${zonesOn}|`)) return; // al arrastrar no cambian de sitio
    if (id === laid) return;
    laid = id;
    const { font, items, got } = arrange(k);
    const important = new Map(items.map((i) => [i.id, i.rank > 0]));
    svg.style.setProperty('--font', `${font / k}px`);
    svg.style.setProperty('--halo', `${3.5 / k}px`);
    for (const p of places) {
      const spot = got.get(p.id);
      p.g.classList.toggle('named', !!spot);
      p.g.classList.toggle('main', !!important.get(p.id));
      p.g.classList.toggle('numbered', !!spot?.extra);
      if (!spot) continue;
      const place = (b) => `translate(${p.x} ${p.y})${b.turn ? ` rotate(${b.turn * 180 / Math.PI})` : ''} translate(${b.lx / k} ${b.ly / k})`;
      const { box, extra } = spot;
      p.text.setAttribute('transform', place(box));
      p.text.setAttribute('text-anchor', box.anchor);
      const x = { start: 0, middle: box.w / 2, end: box.w }[box.anchor] / k;
      p.rows.forEach((t, i) => { t.setAttribute('x', x); t.setAttribute('y', (font * (0.86 + i * 1.12)) / k); });
      if (extra) {
        p.nums.setAttribute('transform', `${place(extra)} scale(${1 / k})`);
        for (const t of p.nums.querySelectorAll('text')) t.setAttribute('transform', `rotate(${-extra.turn * 180 / Math.PI} ${t.getAttribute('x')} 10)`); // las cifras, siempre derechas
      }
    }
  }

  let frame = null; // parte del dibujo que se ve tras encajar, sin los botones: los nombres no se salen de ahí
  /** Vista en la que caben las líneas elegidas, o todas, lo más grande posible. */
  function best() {
    const [w, h] = size();
    const pts = segments.filter((s) => on([s.l])).flatMap((s) => [s.a, s.z]);
    const [xs, ys] = [0, 1].map((i) => pts.map((p) => p[i]));
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    const [bw, bh] = [Math.max(...xs) - x, Math.max(...ys) - y];
    const b = stage.querySelector('.planGuide') ? 58 : 6; // el botón de abajo, si lo hay
    // Arriba están los botones: se deja sitio a su izquierda o debajo, lo que dé un plano mayor.
    const [a] = [{ t: 58, r: 58 }, { t: 106, r: 6 }].map(({ t, r }) => {
      const [fw, fh] = [w - 6 - r, h - t - b];
      const k = Math.min(1.6, (fw - 28) / bw, (fh - 40) / bh);
      return { k, left: 6, t, fw, fh };
    }).sort((p, q) => q.k - p.k);
    const { k, left, t, fw, fh } = a;
    const [fx, fy] = [x + bw / 2 - fw / k / 2, y + bh / 2 - fh / k / 2];
    frame = { x: fx, y: fy, x2: fx + fw / k, y2: fy + fh / k };
    return { k, x: fx - left / k, y: fy - t / k };
  }
  function fit() { stop(); touched = false; view = best(); apply(); }
  const stop = () => { cancelAnimationFrame(moving); moving = 0; };
  /** Lleva la vista poco a poco hasta las líneas elegidas. */
  function glide() {
    stop();
    touched = false;
    const to = best();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { view = to; apply(); return; }
    const from = { ...view };
    const [w, h] = size();
    const mid = (v) => [v.x + w / v.k / 2, v.y + h / v.k / 2];
    const [a, b] = [mid(from), mid(to)];
    let start = null;
    const frame = (now) => {
      start ??= now;
      const t = Math.min(1, (now - start) / 450);
      const e = 1 - (1 - t) ** 3;
      const k = from.k * (to.k / from.k) ** e;
      // El centro avanza al ritmo de la escala, para que no dé un rodeo.
      const m = Math.abs(to.k - from.k) < 1e-3 ? e : (1 / from.k - 1 / k) / (1 / from.k - 1 / to.k);
      view = { k, x: a[0] + (b[0] - a[0]) * m - w / k / 2, y: a[1] + (b[1] - a[1]) * m - h / k / 2 };
      apply();
      moving = t < 1 ? requestAnimationFrame(frame) : 0;
    };
    moving = requestAnimationFrame(frame);
  }
  /** Acerca o aleja dejando quieto el punto (px, py) de la pantalla. */
  function zoom(f, px = size()[0] / 2, py = size()[1] / 2) {
    stop();
    touched = true;
    const k = Math.min(3, Math.max(whole(), view.k * f));
    view.x += px / view.k - px / k;
    view.y += py / view.k - py / k;
    view.k = k;
    apply();
  }

  function draw(stops, zones, colorOf, inkOf) {
    places = [];
    segments = [];
    laid = '';
    const near = {}; // línea y estación: vecinas, para saber dónde acaba cada línea
    const served = {}; // estación: líneas
    const ends = {}; // línea y estación: puntas de sus tramos, para unirlas
    const wide = {}; // estación: extremos del distintivo
    const lines = node('g', { class: 'planLines' });
    for (const [a, b] of WALKS) lines.append(node('path', { d: `M${at(a)}L${at(b)}`, class: 'planWalk' }));
    for (const [names, path] of STROKES) {
      const list = names.split(' ');
      const points = path.map(at);
      list.forEach((l, i) => {
        const o = (i - (list.length - 1) / 2) * W;
        const pts = shifted(points, o);
        pts.slice(1).forEach((z, n) => segments.push({ l, a: pts[n], z }));
        path.filter((id) => typeof id === 'string').forEach((id, n, ids) => { for (const x of [ids[n - 1], ids[n + 1]]) if (x) (near[`${l} ${id}`] ??= new Set()).add(x); });
        lines.append(node('path', { d: `M${pts.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}`, 'data-l': l, stroke: colorOf(l) }));
        path.forEach((id, n) => {
          if (typeof id !== 'string') return;
          (served[id] ??= new Set()).add(l);
          if (n === 0 || n === path.length - 1) (ends[`${l} ${id}`] ??= []).push(pts[n]);
          const w = (wide[id] ??= { n: 0, a: pts[n], b: pts[n] });
          if (list.length > w.n) { wide[id] = { n: list.length, a: pts[n], b: pts[n] }; } else if (list.length === w.n && i) w.b = pts[n];
        });
      });
    }
    for (const [k, pts] of Object.entries(ends)) {
      const l = k.split(' ')[0];
      for (const p of pts.slice(1)) if (Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > 0.5) lines.append(node('path', { d: `M${pts[0]}L${p}`, 'data-l': l, stroke: colorOf(l) }));
    }
    const dots = node('g', { class: 'planStops' });
    const name = new Map(stops.filter((s) => s.kind === 'metro').map((s) => [s.id, s.name]));
    for (const [id, p] of Object.entries(pos)) {
      const label = name.get(id);
      if (!label || !served[id]) continue;
      const g = node('g', { 'data-id': id, 'data-ls': [...served[id]].join(' '), tabindex: 0, role: 'link', 'aria-label': `${label}, ${served[id].size > 1 ? tr`líneas` : tr`línea`} ${[...served[id]].join(', ')}` });
      const w = wide[id];
      g.append(node('circle', { cx: p.x, cy: p.y, r: 18, class: 'hit' }));
      if (HUBS.has(id)) g.append(node('circle', { cx: p.x, cy: p.y, r: 8 + w.n * 2, class: 'hub' }));
      else g.append(node('path', { d: `M${w.a}L${w.b}`, class: 'dotEdge' }), node('path', { d: `M${w.a}L${w.b}`, class: 'dot' }));
      const parts = SPLIT[id] ?? [label];
      const text = node('text');
      const rows = parts.map((x) => node('tspan', {}, x));
      text.append(...rows);
      const zone = zones?.get(id)?.replace(' ', '·');
      if (zone) rows.at(-1).append(node('tspan', { class: 'z' }, ` ${zone}`));
      const ls = [...served[id]].sort((a, b) => a - b);
      const nums = node('g', { class: 'nums' });
      ls.forEach((l, i) => nums.append(node('circle', { cx: 8.5 + i * 18, cy: 10, r: 8, fill: colorOf(l) }), node('text', { x: 8.5 + i * 18, y: 13.6, style: `fill:${inkOf(l)}` }, l)));
      g.append(text, nums);
      places.push({ id, x: p.x, y: p.y, r: HUBS.has(id) ? 10 + w.n * 2 : 5.5 + (w.n - 1) * W / 2, side: p.label, parts, rows, zone, lines: ls, ends: id === '115' ? [] : ls.filter((l) => near[`${l} ${id}`].size === 1), g, text, nums });
      dots.append(g);
    }
    svg.replaceChildren(lines, dots);
  }
  function filter() {
    svg.classList.toggle('some', chosen.size > 0);
    svg.querySelectorAll('[data-l]').forEach((n) => n.classList.toggle('off', chosen.size > 0 && !chosen.has(n.dataset.l)));
    for (const p of places) p.g.classList.toggle('off', !on(p.lines));
    // Las líneas elegidas, por encima de las demás.
    const g = svg.querySelector('.planLines');
    svg.querySelectorAll('.planLines [data-l]:not(.off)').forEach((n) => { if (chosen.size) g.append(n); });
  }

  function gestures() {
    const down = new Map();
    let moved = 0;
    let tapped = 0;
    const local = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    stage.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      stop();
      if (!down.size) moved = 0;
      down.set(e.pointerId, local(e));
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      const old = down.get(e.pointerId);
      if (!old) return;
      const now = local(e);
      const other = [...down].find(([k]) => k !== e.pointerId)?.[1];
      moved += Math.hypot(now[0] - old[0], now[1] - old[1]);
      if (other) {
        const gap = (p) => Math.max(20, Math.hypot(p[0] - other[0], p[1] - other[1]));
        const mid = (p) => [(p[0] + other[0]) / 2, (p[1] + other[1]) / 2];
        const [a, b] = [mid(old), mid(now)];
        view.x -= (b[0] - a[0]) / view.k;
        view.y -= (b[1] - a[1]) / view.k;
        zoom(gap(now) / gap(old), ...b);
        moved = 99;
      } else {
        touched ||= moved > 8;
        view.x -= (now[0] - old[0]) / view.k;
        view.y -= (now[1] - old[1]) / view.k;
        apply();
      }
      down.set(e.pointerId, now);
    });
    const up = (e) => {
      if (!down.delete(e.pointerId) || down.size || moved > 8 || e.type !== 'pointerup') return;
      const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-id]');
      const far = svg.classList.contains('far');
      if (hit && !far && !hit.classList.contains('off')) { open(hit.dataset.id); return; }
      // De lejos las estaciones son muy pequeñas para acertar: un toque acerca. De cerca hacen falta dos.
      if (far || e.timeStamp - tapped < 350) { zoom(far ? 0.9 / view.k : 1.7, ...local(e)); tapped = 0; } else tapped = e.timeStamp;
    };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * 0.0015), ...local(e)); }, { passive: false });
    stage.addEventListener('keydown', (e) => {
      const id = e.target.closest('[data-id]')?.dataset.id;
      if (id && e.key === 'Enter') open(id);
    });
  }

  async function show(stops, withZones) {
    zonesOn ||= withZones;
    const zones = await loadZones().catch(() => null);
    if (box.hidden) return;
    if (!stage) {
      const chips = el('div', 'planChips');
      for (let n = 1; n <= 10; n++) {
        const b = btn('', () => {
          if (!chosen.delete(String(n))) chosen.add(String(n));
          b.setAttribute('aria-pressed', chosen.has(String(n)));
          chips.classList.toggle('some', chosen.size > 0);
          filter();
          glide();
        }, '', tr`Línea ${n}`);
        b.setAttribute('aria-pressed', 'false');
        b.append(badge('metro', String(n)));
        chips.append(b);
      }
      const zone = btn(tr`Zonas`, () => { zonesOn = !zonesOn; svg.classList.toggle('zones', zonesOn); zone.setAttribute('aria-pressed', zonesOn); label(); }, 'planZones');
      zone.setAttribute('aria-pressed', zonesOn);
      stage = el('div', 'planStage');
      svg = node('svg', { 'aria-label': tr`Plano del metro y el tranvía` });
      const tools = el('div', 'planTools', btn('+', () => zoom(1.5), '', tr`Acercar`), btn('−', () => zoom(1 / 1.5), '', tr`Alejar`));
      stage.append(svg, zone, tools, btn(tr`Qué tren coger`, guide, 'planGuide'));
      box.replaceChildren(chips, stage);
      gestures();
      addEventListener('resize', () => { if (stage.clientWidth) tall(); });
      new ResizeObserver(() => { // al girar el móvil se conserva el centro, o se vuelve a encajar si no se ha movido a mano
        const now = size();
        if (!now[0] || now.join() === before.join()) return;
        if (!view) return;
        if (!touched) { fit(); return; }
        view.x += (before[0] - now[0]) / view.k / 2;
        view.y += (before[1] - now[1]) / view.k / 2;
        apply();
      }).observe(stage);
    }
    tall();
    // El color de cada línea sale de su distintivo, para no repetirlo aquí.
    const colors = {};
    for (const b of box.querySelectorAll('.planChips .badge')) colors[b.textContent] = getComputedStyle(b);
    draw(stops, zones, (l) => colors[l].backgroundColor, (l) => colors[l].color);
    svg.classList.toggle('zones', zonesOn);
    box.querySelector('.planZones').setAttribute('aria-pressed', zonesOn);
    filter();
    if (view && touched) apply(); else fit();
  }
  return { show };
}
