// Plano esquemático del metro y el tranvía, dibujado para la app a partir de las estaciones y líneas del GTFS.
// No copia el plano oficial: las posiciones de aquí abajo son propias. Unidades del dibujo, con la y hacia abajo.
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
run('25', 520, 900, 0, 0, 'aboveRight');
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
// Nombres que se ven con el plano entero, a tamaño grande.
const MAIN = new Set('182 186 54 39 64 114 1 107 197 29 67 70 123 132 126'.split(' '));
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
const LABEL = { // desplazamiento, alineación y giro del nombre
  right: [15, 5, 'start', 0], left: [-15, 5, 'end', 0], above: [0, -20, 'middle', 0], below: [0, 31, 'middle', 0],
  aboveRight: [14, -20, 'start', 0], belowRight: [15, 24, 'start', 0], belowLeft: [-12, 22, 'end', 0],
  upRight: [2, -14, 'start', -45], downLeft: [4, 22, 'end', -45], downRight: [-4, 20, 'start', 45],
};

export function createPlan({ box, el, btn, badge, open, guide }) {
  let svg = null;
  let stage = null;
  let view = null; // { x, y, k }: esquina del dibujo y píxeles por unidad
  const chosen = new Set(); // líneas a la vista; ninguna: todas
  let zonesOn = false;
  const bounds = { x: -110, y: 10, w: 1540, h: 1700 };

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
    const far = view.k < 0.55;
    svg.classList.toggle('far', far);
    svg.style.setProperty('--big', `${Math.min(46, 12 / view.k)}px`);
  }
  function fit() {
    const [w, h] = size();
    const k = whole();
    view = { k, x: bounds.x - (w / k - bounds.w) / 2, y: bounds.y - (h / k - bounds.h) / 2 };
    apply();
  }
  /** Acerca o aleja dejando quieto el punto (px, py) de la pantalla. */
  function zoom(f, px = size()[0] / 2, py = size()[1] / 2) {
    const k = Math.min(3, Math.max(whole(), view.k * f));
    if (k === whole()) { fit(); return; }
    view.x += px / view.k - px / k;
    view.y += py / view.k - py / k;
    view.k = k;
    apply();
  }

  function draw(stops, zones, colorOf) {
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
      const g = node('g', { class: MAIN.has(id) ? 'main' : '', 'data-id': id, 'data-ls': [...served[id]].join(' '), tabindex: 0, role: 'link', 'aria-label': `${label}, ${served[id].size > 1 ? tr`líneas` : tr`línea`} ${[...served[id]].join(', ')}` });
      const w = wide[id];
      g.append(node('circle', { cx: p.x, cy: p.y, r: 18, class: 'hit' }));
      if (HUBS.has(id)) g.append(node('circle', { cx: p.x, cy: p.y, r: 8 + w.n * 2, class: 'hub' }));
      else g.append(node('path', { d: `M${w.a}L${w.b}`, class: 'dotEdge' }), node('path', { d: `M${w.a}L${w.b}`, class: 'dot' }));
      const [dx, dy, anchor, turn] = LABEL[p.label];
      const parts = SPLIT[id] ?? [label];
      const t = node('text', { x: 0, y: 0, 'text-anchor': anchor, transform: `translate(${p.x + dx} ${p.y + dy - (parts.length - 1) * 8})${turn ? ` rotate(${turn})` : ''}` });
      parts.forEach((x, i) => t.append(node('tspan', i ? { x: 0, dy: 16 } : {}, x)));
      const z = zones?.get(id);
      if (z) t.append(node('tspan', { class: 'z' }, ` ${z.replace(' ', '·')}`));
      g.append(t);
      dots.append(g);
    }
    svg.replaceChildren(lines, dots);
  }
  function filter() {
    svg.classList.toggle('some', chosen.size > 0);
    svg.querySelectorAll('[data-l]').forEach((n) => n.classList.toggle('off', chosen.size > 0 && !chosen.has(n.dataset.l)));
    svg.querySelectorAll('[data-ls]').forEach((n) => n.classList.toggle('off', chosen.size > 0 && !n.dataset.ls.split(' ').some((l) => chosen.has(l))));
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
        }, '', tr`Línea ${n}`);
        b.setAttribute('aria-pressed', 'false');
        b.append(badge('metro', String(n)));
        chips.append(b);
      }
      const zone = btn(tr`Zonas`, () => { zonesOn = !zonesOn; svg.classList.toggle('zones', zonesOn); zone.setAttribute('aria-pressed', zonesOn); }, 'planZones');
      zone.setAttribute('aria-pressed', zonesOn);
      stage = el('div', 'planStage');
      svg = node('svg', { 'aria-label': tr`Plano del metro y el tranvía` });
      const tools = el('div', 'planTools', btn('+', () => zoom(1.5), '', tr`Acercar`), btn('−', () => zoom(1 / 1.5), '', tr`Alejar`));
      stage.append(svg, zone, tools, btn(tr`Qué tren coger`, guide, 'planGuide'));
      box.replaceChildren(chips, stage);
      gestures();
      addEventListener('resize', () => { if (stage.clientWidth) tall(); });
      new ResizeObserver(() => { // al girar el móvil se conserva el centro, o el plano entero
        const now = size();
        if (!now[0] || now.join() === before.join()) return;
        if (!view) return;
        const full = view.k <= Math.min(before[0] / bounds.w, before[1] / bounds.h) * 1.05;
        view.x += (before[0] - now[0]) / view.k / 2;
        view.y += (before[1] - now[1]) / view.k / 2;
        if (full) fit(); else apply();
      }).observe(stage);
    }
    tall();
    // El color de cada línea sale de su distintivo, para no repetirlo aquí.
    const colors = {};
    for (const b of box.querySelectorAll('.planChips .badge')) colors[b.textContent] = getComputedStyle(b).backgroundColor;
    draw(stops, zones, (l) => colors[l]);
    svg.classList.toggle('zones', zonesOn);
    box.querySelector('.planZones').setAttribute('aria-pressed', zonesOn);
    filter();
    if (view) apply(); else fit();
  }
  return { show };
}
