// Seguimiento de un trayecto en marcha. Todo lo que necesita se guarda al empezar, así que funciona sin internet.
// La posición sale del GPS o de la red si es precisa; si no, se estima con el horario desde el último dato seguro.
import { locationOff } from './ubicacion.js';
import { metres } from './planner.js';
import { loadDoors } from './access.js';
import { walkLink } from './maps.js';
import { doorText, exitFor, exitsToShow, openExits } from './salidas.js';
import { tr } from './i18n.js';
import { street } from './calles.js';

const KEY = 'trayecto-v1';
const MIN = 60000;
const PRECISE = 100; // metros de error máximo para fiarse de la ubicación
const FRESH = 30000; // lo que vale una ubicación
const TRUST_TAP = MIN; // tras corregir a mano, el GPS espera un poco

/**
 * Puntos del trayecto en orden. Cada uno: { key, name, lat, lon, arr, dep, wait, edge }.
 * `arr` y `dep`: hora prevista (ms). `wait`: no se sale antes de `dep`. `edge`: cómo se va al siguiente.
 * `rides` da las paradas de cada trayecto: [{ key, name, lat, lon, at }].
 */
/** Nombre de un punto del recorrido: el de una dirección, en la lengua elegida. */
const label = (n) => (n.key.startsWith('place:') ? street(n.name) : n.name);
export function buildNodes(plan, from, to, rides) {
  const nodes = [];
  const place = (p, arr, wait) => ({ key: `${p.kind}:${p.id}`, name: p.name, lat: p.lat, lon: p.lon, arr, dep: arr, wait });
  let walk = null;
  let k = 0;
  for (const l of plan.legs) {
    if (l.mode === 'walk') { walk = l.min; continue; }
    const list = rides[k++];
    const prev = nodes.at(-1);
    const board = { ...list[0], arr: list[0].at, dep: list[0].at, wait: true };
    if (!prev) {
      if (walk) {
        const start = place(from, board.dep - walk * MIN, true);
        nodes.push({ ...start, edge: { mode: 'walk' } }, board);
      } else nodes.push(board);
    } else if (prev.key === board.key) Object.assign(prev, { dep: board.dep, wait: true });
    else {
      prev.edge = { mode: 'walk' };
      board.arr = prev.dep + Math.max(1, walk ?? 1) * MIN;
      nodes.push(board);
    }
    const edge = { mode: l.mode, line: l.line, dest: l.dest };
    list.slice(1).forEach((s) => { nodes.at(-1).edge = edge; nodes.push({ ...s, arr: s.at, dep: s.at, wait: false }); });
    walk = null;
  }
  if (walk) { nodes.at(-1).edge = { mode: 'walk' }; nodes.push(place(to, nodes.at(-1).dep + walk * MIN, false)); }
  return nodes;
}

/** Horas esperadas desde un dato seguro: en `at` se estaba en el punto `i`, o a una fracción `f` del tramo siguiente. */
export function project(nodes, { i, f, at }) {
  const est = nodes.map((n) => ({ arr: Math.min(n.arr, at), dep: Math.min(n.dep, at) })); // las ya pasadas
  const leave = (n, arr) => (n.wait ? Math.max(n.dep, arr) : arr + (n.dep - n.arr));
  const span = (j) => Math.max(1, nodes[j + 1].arr - nodes[j].dep);
  est[i] = f ? { arr: at - f * span(i), dep: at - f * span(i) } : { arr: at, dep: leave(nodes[i], at) };
  for (let j = i + 1; j < nodes.length; j++) {
    const arr = est[j - 1].dep + span(j - 1);
    est[j] = { arr, dep: leave(nodes[j], arr) };
  }
  return est;
}

/** Punto del trayecto a una hora, a partir del punto `i`: { i, f }. */
export function positionAt(est, now, i = 0) {
  while (i < est.length - 1 && est[i + 1].arr <= now) i++;
  if (i === est.length - 1 || now <= est[i].dep) return { i, f: 0 };
  return { i, f: Math.min(0.99, (now - est[i].dep) / (est[i + 1].arr - est[i].dep)) };
}

/** Sitio del trayecto que encaja con una ubicación, o null si está fuera de él. `near`: dónde se esperaba estar. */
export function match(nodes, fix, near) {
  const time = ({ i, f }) => nodes[i].dep + (f ? f * (nodes[i + 1].arr - nodes[i].dep) : 0);
  const kx = 111200 * Math.cos(39.5 * Math.PI / 180);
  const xy = (p) => [(p.lon - fix.lon) * kx, (p.lat - fix.lat) * 111200];
  let best = null;
  const offer = (i, f, off) => {
    const cost = off + 40 * Math.abs(time({ i, f }) - time(near)) / MIN;
    if (!best || cost < best.cost) best = { i, f, cost };
  };
  const at = (n) => Number.isFinite(n?.lat) && metres(n, fix) <= 60 + fix.accuracy;
  nodes.forEach((n, i) => {
    const has = Number.isFinite(n.lat);
    const away = has ? metres(n, fix) : Infinity;
    if (away <= 60 + fix.accuracy) offer(i, 0, away / 2);
    const next = nodes[i + 1];
    if (!next || !has || !Number.isFinite(next.lat) || at(n) || at(next)) return; // en la parada, no en el tramo
    const length = metres(n, next);
    if (n.edge.mode === 'walk') {
      const left = metres(next, fix); // andando no se va en línea recta: cuenta lo que falta
      if (left <= length * 1.3 + 200 && away <= length * 1.3 + 200) offer(i, Math.min(0.95, Math.max(0.05, 1 - left / Math.max(1, length))), 60);
      return;
    }
    const [ax, ay] = xy(n);
    const [bx, by] = xy(next);
    const f = Math.min(0.95, Math.max(0.05, -(ax * (bx - ax) + ay * (by - ay)) / Math.max(1, length * length)));
    const off = Math.hypot(ax + f * (bx - ax), ay + f * (by - ay));
    if (off <= (n.edge.mode === 'metro' ? 300 : 180) + fix.accuracy) offer(i, f, off);
  });
  return best && { i: best.i, f: best.f };
}

export function createFollow({ $, el, btn, badge, onChange }) {
  let trip = null; // { nodes, anchor, by, to }
  let fix = null; // última ubicación precisa: { at, accuracy, on }
  let problem = '';
  let watch = null;
  let timer = 0;
  let lock = null;
  let asking = false;
  let warned = -1;
  let all = false; // enseñar también las paradas que ya quedan atrás
  const box = $('#follow');
  try { trip = JSON.parse(localStorage.getItem(KEY)); } catch { /* sin trayecto guardado */ }
  if (trip && Date.now() > trip.nodes.at(-1).arr + 120 * MIN) { trip = null; forget(); }
  if (trip?.access) loadDoors().then(() => draw(), () => {});
  function forget() { try { localStorage.removeItem(KEY); } catch { /* almacenamiento bloqueado */ } }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(trip)); } catch { /* sigue en memoria */ } };
  const hour = (ms) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms);
  const minutes = (ms) => { const m = Math.round(ms / MIN); return m < 1 ? tr`ahora` : m < 60 ? tr`en ${m} min` : tr`a las ${hour(ms + Date.now())}`; };

  function located({ coords, timestamp }) {
    if (!trip || Date.now() - timestamp > FRESH) return;
    problem = '';
    if (coords.accuracy > PRECISE) { draw(); return; }
    if (trip.by === 'tap' && Date.now() - trip.anchor.at < TRUST_TAP) return;
    const now = Date.now();
    const here = { lat: coords.latitude, lon: coords.longitude, accuracy: coords.accuracy };
    const p = match(trip.nodes, here, positionAt(project(trip.nodes, trip.anchor), now, trip.anchor.i));
    fix = { at: now, accuracy: coords.accuracy, on: !!p };
    if (p) {
      trip.anchor = { ...p, at: now };
      trip.by = 'gps';
      trip.seen = now;
      save();
    }
    draw();
  }
  function run() {
    if (!trip || watch != null) return;
    if (navigator.geolocation && !locationOff()) {
      watch = navigator.geolocation.watchPosition(located, (e) => {
        problem = e.code === 1 ? tr`La app no tiene permiso para usar tu ubicación.` : '';
        draw();
      }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    }
    timer = setInterval(draw, 5000);
    awake();
  }
  function halt() {
    if (watch != null) navigator.geolocation.clearWatch(watch);
    watch = null;
    clearInterval(timer);
    sleep();
  }
  function sleep() {
    lock?.release().catch(() => {});
    lock = null;
  }
  /** Que la pantalla no se apague mientras se mira el trayecto. */
  async function awake() {
    if (!trip || document.hidden || box.hidden) return;
    if (asking || (lock && !lock.released)) return;
    asking = true;
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* el móvil no lo permite */ }
    asking = false;
    if (!trip || box.hidden) sleep(); // se ha terminado mientras tanto
  }
  document.addEventListener('visibilitychange', () => { awake(); draw(); });

  function end() { halt(); trip = null; fix = null; forget(); onChange(); location.hash = '#/ir'; }

  /** Enlace a Maps del tramo a pie que empieza en el punto `j`. El primero y el que se está andando salen de donde esté la persona. */
  function mapsLink(j, now) {
    const [a, c] = [trip.nodes[j], trip.nodes[j + 1]].map((n) => { const [kind, id] = n.key.split(':'); return { ...n, kind, id }; });
    const way = wayOut(j);
    const exit = way?.named ?? way?.shown[0];
    if (exit) Object.assign(way.entering ? c : a, { lat: exit.lat, lon: exit.lon });
    return walkLink(j && !now ? a : null, c, label(trip.nodes[j + 1]), trip.access, a);
  }
  /** Por qué puerta se sale o se entra si el tramo a pie que empieza en el punto `j` va del metro a la calle o al revés: { named } o { shown }, con { station, place, entering }. */
  function wayOut(j) {
    const [a, c] = [trip.nodes[j], trip.nodes[j + 1]];
    if (trip.access || a.edge?.mode !== 'walk') return null;
    const [before, entering] = [trip.nodes[j - 1]?.edge.mode === 'metro', c.key.startsWith('metro:')];
    if (before === entering) return null;
    const [station, place] = entering ? [c, a] : [a, c];
    const id = station.key.split(':')[1];
    const named = exitFor(id, place);
    const shown = named ? null : exitsToShow(id, place);
    return named || shown ? { named, shown, station, place, entering } : null;
  }
  const exitBtn = ({ shown, station, place, entering }) => btn(entering ? tr`Por dónde entrar` : tr`Por dónde salir`, () => openExits({ el, btn }, station, place, label(place), shown, entering), 'exitBtn');
  const exitText = ({ named, entering }) => doorText(entering, ...named.names);
  /** A dónde va: el último punto, si es una dirección, se nombra en la lengua elegida. */
  const headed = () => (trip.nodes.at(-1).key.startsWith('place:') ? street(trip.to) : trip.to);
  /** Lo que hay que hacer ahora. */
  function headline(p, est, now, sure) {
    const { nodes } = trip;
    const n = nodes[p.i];
    const last = nodes.length - 1;
    if (p.i === last) return { title: sure ? tr`Has llegado` : tr`Ya deberías haber llegado`, text: label(n) };
    let off = p.i + 1; // donde acaba este tramo
    while (off < last && nodes[off].edge === nodes[off - 1].edge) off++;
    while (off < last && nodes[off].edge.mode !== 'walk' && !nodes[off].wait) off++;
    const e = n.edge;
    if (e.mode === 'walk') {
      const goal = nodes[p.i + 1];
      const wait = !p.f && now < est[p.i].dep;
      return {
        title: wait ? tr`Sal ${minutes(est[p.i].dep - now)}` : tr`Camina hasta ${label(goal)}`,
        text: goal.edge ? goal.edge.mode === 'bus' ? tr`El bus sale a las ${hour(goal.dep)}` : tr`El metro sale a las ${hour(goal.dep)}` : tr`Llegas a las ${hour(est[p.i + 1].arr)}`,
      };
    }
    if (!p.f && n.wait) return { title: tr`Espera en ${label(n)}`, ride: e, text: now > n.dep + MIN ? tr`Debía salir a las ${hour(n.dep)}` : tr`Sale ${minutes(est[p.i].dep - now)}` };
    const left = off - p.i;
    if (left === 1) return { title: tr`Bájate en la próxima: ${label(nodes[off])}`, ride: e, text: tr`Llega ${minutes(est[off].arr - now)}`, alert: off };
    return { title: tr`Próxima: ${label(nodes[p.i + 1])}`, ride: e, text: tr`Te bajas en ${label(nodes[off])}, faltan ${left} paradas, ${hour(est[off].arr)}` };
  }
  const sureNow = (now) => fix?.on && now - fix.at < FRESH && trip.by === 'gps';
  function trust(now) {
    if (sureNow(now)) return el('p', 'sure', el('strong', '', tr`Ubicación precisa.`), tr` Margen de ${Math.max(1, Math.round(fix.accuracy))} m.`);
    const why = problem || (fix && !fix.on && now - fix.at < FRESH ? tr`Tu ubicación no encaja con este trayecto.` : tr`No hay ubicación precisa.`);
    const base = trip.by === 'gps' ? tr`el horario y tu última posición, de las ${hour(trip.seen)}` : trip.by === 'tap' ? tr`el horario y la parada que marcaste a las ${hour(trip.anchor.at)}` : tr`el horario`;
    return el('p', 'guess', el('strong', '', tr`Estimación, puede fallar.`), tr` ${why} Calculado con ${base}. Si no coincide, toca tu parada.`);
  }
  function draw() {
    if (!trip || box.hidden) return;
    const { nodes } = trip;
    const now = Date.now();
    const est = project(nodes, trip.anchor);
    const p = sureNow(now) && !trip.anchor.f ? { i: trip.anchor.i, f: 0 } : positionAt(est, now, trip.anchor.i); // el GPS dice que sigue en la parada
    const h = headline(p, est, now, sureNow(now));
    if (h.alert && warned !== h.alert) { warned = h.alert; navigator.vibrate?.([300, 150, 300]); }
    const late = nodes.findIndex((n, j) => j > p.i && n.wait && est[j].arr > n.dep + MIN);
    const way = wayOut(p.i);
    const card = el('article', `card now${h.alert ? ' alert' : ''}`,
      el('h2', '', h.title),
      el('div', 'nowText', h.ride ? badge(h.ride.mode, h.ride.line) : null, el('span', '', h.ride?.dest ? tr`Destino ${h.ride.dest}. ${h.text}` : h.text)),
      way?.named ? el('div', 'nowText', el('strong', '', exitText(way))) : null,
      way?.shown ? el('div', 'walkLinks', mapsLink(p.i, true), exitBtn(way)) : nodes[p.i].edge?.mode === 'walk' ? mapsLink(p.i, true) : null,
      trust(now),
      late > 0 ? el('p', 'guess', el('strong', '', tr`Vas con retraso.`), tr` Puede que no llegues a la salida de las ${hour(nodes[late].dep)} en ${label(nodes[late])}.`) : null);
    const list = el('ol', 'path', ...nodes.map((n, j) => {
      const e = n.edge;
      const state = j < p.i || (j === p.i && p.f) ? 'done' : j === p.i ? 'here' : '';
      const b = btn('', () => { trip.anchor = { i: j, f: 0, at: Date.now() }; trip.by = 'tap'; save(); draw(); }, '', tr`Estoy en ${label(n)}`);
      b.append(el('span', '', label(n), n.wait && e && e.mode !== 'walk' ? el('small', '', badge(e.mode, e.line), e.dest ? tr` Destino ${e.dest}` : '') : e?.mode === 'walk' ? el('small', '', wayOut(j)?.named ? exitText(wayOut(j)) : tr`Andando`) : null),
        el('time', '', hour(n.wait ? est[j].dep : est[j].arr)));
      const li = el('li', `${state} ${e?.mode ?? ''}${n.wait || !e || e.mode === 'walk' || j === 0 ? ' key' : ''}`, b);
      if (e && e.mode !== 'walk') li.style.setProperty('--ride', getComputedStyle(lineColor(e)).backgroundColor);
      if (j === p.i && p.f) { const dot = el('i', 'dot'); dot.style.top = `${Math.round(p.f * 100)}%`; li.append(dot); }
      if (state === 'here') li.setAttribute('aria-current', 'step');
      if (e?.mode === 'walk' && j > p.i) li.append(...[wayOut(j)?.shown ? el('div', 'walkLinks', mapsLink(j), exitBtn(wayOut(j))) : mapsLink(j)].filter(Boolean)); // el de ahora va en la tarjeta
      return li;
    }));
    const past = p.i - 1; // se deja a la vista la anterior
    if (past >= 3 && !all) {
      [...list.children].slice(0, past).forEach((li) => { li.hidden = true; });
      list.prepend(el('li', 'more', btn(tr`Ver las ${past} paradas anteriores`, () => { all = true; draw(); })));
    }
    const keep = document.activeElement?.closest('#follow .path') ? [...box.querySelectorAll('.path button')].indexOf(document.activeElement) : -1;
    box.replaceChildren(
      el('div', 'top', el('div', '', el('h1', '', tr`Hacia ${headed()}`), el('div', 'muted', tr`Llegas a las ${hour(est.at(-1).arr)}`)), btn(tr`Terminar`, end)),
      card, list,
      el('p', 'muted', tr`Deja la app abierta durante el viaje. Funciona aunque te quedes sin internet.`));
    if (keep >= 0) box.querySelectorAll('.path button')[keep]?.focus({ preventScroll: true });
  }
  const colors = new Map();
  /** Un distintivo escondido de cada línea, para usar su color en el recorrido. */
  function lineColor(e) {
    const k = `${e.mode}${e.line}`;
    if (!colors.has(k)) { const b = badge(e.mode, e.line); b.style.cssText += ';position:absolute;visibility:hidden'; document.body.append(b); colors.set(k, b); }
    return colors.get(k);
  }

  return {
    active: () => trip && { to: headed() },
    start(nodes, to, access = false) {
      halt();
      trip = { nodes, to, access, anchor: { i: 0, f: 0, at: Date.now() }, by: 'time' };
      fix = null;
      warned = -1;
      all = false;
      problem = '';
      save();
      onChange();
      location.hash = '#/viaje';
    },
    /** Al ir a otra sección el trayecto sigue, pero la pantalla ya puede apagarse. */
    leave: () => sleep(),
    show() { if (!trip) { location.replace('#/ir'); return; } run(); awake(); draw(); },
  };
}
