// «Qué tren coger» (#/tren): el letrero que hay que buscar en cada trayecto favorito, a la ida y a la vuelta, y un repaso corto.
// Los letreros salen del horario (rumbos.js); aquí no hay ninguno escrito.
import { loadRuns, mainOf, wayOf } from './rumbos.js';
import { PLACED } from './plano.js';
import { nearStations } from './planner.js';
import { closeOutside } from './dialog.js';
import { tr } from './i18n.js';
import { street } from './calles.js';

const ASKED = 5;
const shuffle = (list) => list.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);

/** `trips`: devuelve los trayectos favoritos [{ from, to, via }], con sus extremos al día. */
export function createGuide({ box, el, btn, badge, trips }) {
  let runs = null;
  let run = 0;
  let stops = [];
  const nameOf = (id) => stops.find((s) => s.kind === 'metro' && s.id === id)?.name ?? id;

  /** Estación de un extremo: la suya o, si es una dirección o una parada de bus, la más cercana. */
  const station = (end) => (end.kind === 'metro' ? { id: end.id, name: nameOf(end.id) } : ((near) => near && { id: near.id, name: end.kind === 'place' ? street(end.name) : end.name, near: nameOf(near.id) })(nearStations(end, stops)[0]));
  const sign = (s, cls = '') => el('span', `sign ${cls}`, badge('metro', s.line), el('span', '', s.dest));
  /** Los mismos letreros juntos, con todas sus líneas: «3 9 Machado». */
  const joined = (list) => {
    const byDest = new Map();
    for (const s of list) byDest.set(s.dest, [...(byDest.get(s.dest) ?? []), s]);
    return [...byDest].map(([dest, same]) => ({ dest, lines: [...new Set(same.map((s) => s.line))].sort((a, b) => a - b), night: same.every((s) => s.night), often: same.some((s) => s.often), off: same[0].off }));
  };

  /** Punta del otro lado de la línea en esa estación, si la hay. */
  const opposite = (leg, top) => leg.signs.away.find((s) => s.line === top.line);
  /** Izquierda o derecha, como en el plano: así cada letrero cae siempre en el mismo lado. */
  function toRight(top, other) {
    const at = (s) => s && PLACED[stops.find((x) => x.kind === 'metro' && x.name === s.dest)?.id];
    const [a, b] = [at(top), at(other)];
    if (!a || !b) return true;
    return Math.abs(a.x - b.x) > 5 ? a.x > b.x : a.y < b.y;
  }
  /** La línea con la estación en medio y un letrero a cada lado. `sides`, izquierda y derecha: { dest, stops: [nombres], on } o null. */
  function drawing(line, here, sides, stop = false) {
    const parts = sides.flatMap((side, i) => {
      if (!side) return [];
      const cls = `${i ? 'r' : 'l'}${side.on ? ' lit' : ''}`;
      return [el('span', `to ${cls}`, side.dest), el('i', `rail l${line} ${cls}`), stop && side.stops.length ? el('i', `goal ${cls}`) : null,
        side.stops.length ? el('div', `goals ${cls}`, ...side.stops.map((n) => el('span', '', n))) : null];
    });
    return el('div', `track2${stop ? ' one' : ''}`, ...parts, el('i', 'you'), el('span', 'youName', here));
  }
  function legDrawing(leg, goal) {
    const [top] = mainOf(leg.signs);
    const other = opposite(leg, top);
    const go = { dest: top.dest, stops: top.dest === goal ? [] : [goal], on: true };
    const back = other && { dest: other.dest, stops: [] };
    return drawing(top.line, nameOf(leg.from), toRight(top, other) ? [back, go] : [go, back], true);
  }

  /** Una frase con letreros detrás, o nada si no hay. */
  function line(text, list) {
    if (!list.length) return null;
    return el('div', 'also', el('span', 'muted', text), ...list.map((g) => el('span', 'sign', ...g.lines.map((l) => badge('metro', l)),
      el('span', '', g.dest, g.night ? el('small', '', tr` de noche`) : g.often ? null : el('small', '', tr` pocos al día`)))));
  }
  function details(legs, end) {
    return legs.flatMap((leg, i) => {
      const { signs } = leg;
      const [top] = mainOf(signs);
      const last = i === legs.length - 1;
      const group = (list, by) => { const m = new Map(); for (const s of list) m.set(s[by], [...(m.get(s[by]) ?? []), s]); return [...m]; };
      return [
        i ? el('hr') : null,
        legDrawing(leg, nameOf(leg.to)),
        line(tr`También te vale`, joined(signs.good.filter((s) => s !== top))),
        ...group(signs.other, 'via').map(([via, list]) => line(via ? tr`También, cambiando en ${nameOf(via)}` : tr`También, sin cambiar`, joined(list))),
        line(tr`Se quedan antes`, joined(signs.short)),
        ...group(signs.branch, 'off').map(([off, list]) => line(tr`Se desvían en ${nameOf(off)}`, joined(list))),
        last && end.near ? el('p', 'muted', tr`${end.name} queda cerca de la estación ${end.near}.`) : null,
      ].filter(Boolean);
    });
  }
  function direction(legs, end, start) {
    const d = el('details', 'way');
    const steps = legs.map((leg, i) => {
      const s = sign(mainOf(leg.signs)[0], 'big');
      return i || leg.walk ? el('span', 'step', el('span', 'muted', leg.walk ? tr`andando hasta ${nameOf(leg.from)}` : tr`cambia en ${nameOf(leg.from)}`), s) : s;
    });
    const head = el('summary', '', el('span', 'ends', el('strong', '', tr`A ${end.name}`), el('span', 'muted', tr`Desde ${start.name}`)), el('span', 'steps2', ...steps));
    d.append(head);
    d.ontoggle = () => { if (d.open && d.children.length === 1) d.append(el('div', 'wayMore', ...details(legs, end))); };
    return d;
  }

  /** Desde la estación que más se repite: qué destinos caen a cada lado de la línea. */
  function hubCard(ways) {
    const count = new Map();
    for (const w of ways) for (const e of [w.a, w.b]) count.set(e.id, (count.get(e.id) ?? 0) + 1);
    const [id, n] = [...count].sort((a, b) => b[1] - a[1])[0];
    if (n < 2) return null;
    const lines = new Map(); // línea: { letrero: { top, leg, goals } }
    for (const w of ways) {
      if (w.a.id !== id && w.b.id !== id) continue;
      const [legs, end] = w.a.id === id ? [w.way.out, w.b] : [w.way.back, w.a];
      if (legs?.[0].from !== id) continue;
      const [top] = mainOf(legs[0].signs);
      if (!lines.has(top.line)) lines.set(top.line, new Map());
      const sides = lines.get(top.line);
      if (!sides.has(top.next)) sides.set(top.next, { top, leg: legs[0], goals: [] });
      sides.get(top.next).goals.push(end.name);
    }
    const card = el('article', 'card hub2', el('h2', '', tr`En ${nameOf(id)}`));
    for (const [l, sides] of [...lines].sort((a, b) => b[1].size - a[1].size).slice(0, 2)) {
      const [one, two] = [...sides.values()];
      const other = two?.top ?? opposite(one.leg, one.top);
      const mine = { dest: one.top.dest, stops: one.goals, on: true };
      const rest = other && { dest: other.dest, stops: two?.goals ?? [], on: !!two };
      card.append(el('div', 'lineName', badge('metro', l), tr`Línea ${l}`), drawing(l, nameOf(id), toRight(one.top, other) ? [rest, mine] : [mine, rest]));
    }
    return card;
  }

  /* Repaso */
  function questions(ways) {
    const seen = new Set();
    const all = shuffle(ways.flatMap((w) => [[w.way.out, w.b], [w.way.back, w.a]]).filter(([legs]) => legs).flatMap(([legs, end]) => legs.map((leg, i) => {
      const [top] = mainOf(leg.signs);
      const { away, short, branch } = leg.signs;
      const goal = nameOf(leg.to);
      // Con dos cambios no se ha mirado si otros letreros valen por otro camino: solo se pregunta por el sentido.
      const sure = legs.length < 3 || i === legs.length - 1;
      const wrong = [
        ...away.filter((s) => s.line === top.line).slice(0, 1).map((s) => [s, tr`Va hacia el otro lado.`]),
        ...short.filter((s) => sure && s.often).slice(0, 1).map((s) => [s, tr`Se queda antes de llegar a ${goal}.`]),
        ...branch.filter((s) => sure && s.often).slice(0, 1).map((s) => [s, tr`Se desvía en ${nameOf(s.off)}.`]),
        ...away.filter((s) => sure && s.often && s.line !== top.line).map((s) => [s, tr`No pasa por ${goal}.`]),
      ].filter(([s], n, list) => ![...leg.signs.good, ...leg.signs.other].some((g) => g.dest === s.dest) && list.findIndex(([x]) => x.dest === s.dest) === n).slice(0, 2);
      const from = nameOf(leg.from);
      const text = i ? tr`Vas a ${end.name} y cambias en ${from}. ¿Qué tren coges?` : legs.length > 1 ? tr`Estás en ${from} y vas a ${end.name}. ¿Qué tren coges primero?` : tr`Estás en ${from} y vas a ${end.name}. ¿Qué tren coges?`;
      return wrong.length && { leg, goal, top, text, options: shuffle([[top, ''], ...wrong]) };
    })).filter(Boolean)).filter((q) => { const k = `${q.leg.from}-${q.leg.to}`; return !seen.has(k) && seen.add(k); });
    // Primero, preguntas con respuestas distintas; las parecidas solo si faltan.
    const first = new Set();
    const fresh = all.filter((q) => { const k = `${q.leg.from}|${q.top.dest}`; return !first.has(k) && first.add(k); });
    return [...fresh, ...all.filter((q) => !fresh.includes(q))].slice(0, ASKED);
  }
  function quiz(ways) {
    const list = questions(ways);
    if (!list.length) return;
    const dialog = el('dialog', 'days quiz');
    dialog.setAttribute('aria-label', tr`Repaso`);
    const missed = [];
    const close = btn(tr`Cerrar`, () => dialog.close());
    const ask = (n) => {
      const q = list[n];
      const say = el('div', 'verdict');
      say.setAttribute('role', 'status');
      const next = btn(n < list.length - 1 ? tr`Siguiente` : tr`Ver el resultado`, () => (n < list.length - 1 ? ask(n + 1) : end()), 'main');
      next.disabled = true;
      const options = q.options.map(([s, why]) => {
        const b = btn('', () => {
          for (const [i, o] of options.entries()) { o.disabled = true; if (q.options[i][0] === q.top) { o.classList.add('right'); o.append(el('span', 'mark', '✓')); } }
          if (why) { b.classList.add('wrong'); b.append(el('span', 'mark', '✕')); missed.push(q); }
          say.replaceChildren(el('p', '', why ? tr`No. ${why}` : tr`Sí.`), legDrawing(q.leg, q.goal));
          next.disabled = false;
          next.focus({ preventScroll: true });
          say.scrollIntoView({ block: 'nearest' });
        }, 'option');
        b.append(sign(s));
        return b;
      });
      const head = el('h2', '', q.text);
      head.tabIndex = -1;
      dialog.replaceChildren(el('div', 'quizBody', el('div', 'muted', tr`${n + 1} de ${list.length}`), head, ...options, say), el('div', 'actions', close, next));
      head.focus({ preventScroll: true });
    };
    const end = () => {
      const good = list.length - missed.length;
      const head = el('h2', '', tr`${good} de ${list.length} bien`);
      head.tabIndex = -1;
      dialog.replaceChildren(el('div', 'quizBody', head,
        ...(missed.length ? [el('p', 'muted', tr`Para recordar:`), ...missed.map((q) => el('div', 'remember', el('span', '', tr`De ${nameOf(q.leg.from)} a ${q.goal}`), sign(q.top)))] : [])),
      el('div', 'actions', close, btn(tr`Repetir`, () => { dialog.close(); quiz(ways); }, 'main')));
      head.focus({ preventScroll: true });
    };
    closeOutside(dialog);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
    ask(0);
  }

  async function show(allStops) {
    stops = allStops;
    const me = ++run;
    const list = trips();
    const title = el('h2', 'guideTitle', tr`Qué tren coger`);
    const add = el('a', 'btn', tr`Añadir un trayecto`);
    add.href = '#/ir';
    if (!list.length) {
      box.replaceChildren(title, el('p', 'muted', tr`Guarda un trayecto con la estrella y aquí verás qué tren coger, a la ida y a la vuelta.`), add);
      return;
    }
    if (!runs) {
      box.replaceChildren(title, el('p', 'muted', tr`Cargando…`));
      try { runs = await loadRuns(); } catch { if (me === run) box.replaceChildren(title, el('p', 'muted', tr`No se ha podido cargar el horario. Vuelve a intentarlo con conexión.`)); return; }
      if (me !== run) return;
    }
    const ways = [];
    for (const t of list) {
      const [a, b] = [station(t.from), station(t.to)];
      const way = a && b && a.id !== b.id && wayOf(runs, a.id, b.id, t.via);
      if (way?.out || way?.back) ways.push({ a, b, way });
      await new Promise((ok) => { setTimeout(ok); }); // calcular un cambio cuesta: entre uno y otro, la pantalla sigue viva
      if (me !== run) return;
    }
    if (!ways.length) { box.replaceChildren(title, el('p', 'muted', tr`Ninguno de tus trayectos favoritos va en metro.`), add); return; }
    box.replaceChildren(...[title, hubCard(ways),
      ...ways.map((w) => el('article', 'card pair', ...[[w.way.out, w.b, w.a], [w.way.back, w.a, w.b]].filter(([legs]) => legs).map((x) => direction(...x)))),
      el('div', 'actions guideEnd', btn(tr`Repaso corto`, () => quiz(ways), 'main'), add),
      el('p', 'muted', tr`Según el horario de las próximas dos semanas. Mira siempre el letrero del tren.`)].filter(Boolean));
  }
  return { show, leave: () => { run++; } };
}
