import { loadZones, zoneOf } from './zones.js';
import { createPlan } from './plano.js';
import { createCards } from './tarjetas.js';
import { createGuide } from './chuleta.js';
import { fetchDepartures, fetchMetroLive, LIVE_API, loadStops, valenciaSeconds } from './sources.js';
import { openSetup } from './setup.js';
import { nameOf, street } from './calles.js';
import { findAddress, parseAddress, placeSearch, toPlace, whereAmI } from './places.js';
import { createNear } from './near.js';
import { addVoice } from './voz.js';
import { buildNodes, createFollow } from './follow.js';
import { alertsFor, alertsForPlan, lineOf, specialDays, when as alertWhen } from './alerts.js';
import { checkTrips, createAccess } from './access.js';
import { createModeMenu } from './medio.js';
import { openOrder } from './order.js';
import { openVia } from './transbordo.js';
import { timetableBoard } from './board.js';
import { busColor } from './colors.js';
import { availableDays, inMinutes, lead, driftText, nightNote, valenciaNow, addDays, dayDiff, dayName, hhmm } from './timetable.js';
import { changeStations, planCombined, prune, rideStops } from './combine.js';
import { planMetro, planBus, metres, walkMinutes } from './planner.js';
import { closeOutside } from './dialog.js';
import { walkLink } from './maps.js';
import { doorText, exitFor, exitsReady, exitsToShow, openExits } from './salidas.js';
import { tr, lang, locale } from './i18n.js';
import { changed } from './tiempos.js';
import { changesAt, preferred, preferredFirst } from './cambios.js';
import { openSettings } from './ajustes.js';
import { readLink } from './enlace.js';
import { openImport } from './guardar.js';
import { amounts, justRestored } from './copia.js';
import { byRoad, isBus, KINDS, metrobusOn, netsOf, trainsOn, visible } from './redes.js';
import { trainDepartures } from './tren.js';
import { metrobusDepartures } from './metrobus.js';
import { locate, nearestFirst, onPosition, position, soon } from './ubicacion.js';
import { matchPlaces, onPlaceChange, openPlace, placeChips, savedAt } from './lugares.js';

const FAV_KEY = 'favoritas-v1';
const LINES_KEY = 'lineas-v1';
const TRIP_KEY = 'viaje-v1';
const LAST_KEY = 'seccion-v1'; // a la que se vuelve al cerrar el plano
const MODES = ['both', 'rail', 'metro', 'bus'];
const USUALS_KEY = 'habituales-v1';
const USUAL_KEY = 'habitual-v1'; // cuando se llamaban habituales y solo se podía guardar uno
const $ = (s) => document.querySelector(s);
const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k != null));
  return n;
};
const btn = (text, fn, cls, label) => {
  const b = el('button', cls, text);
  b.type = 'button';
  if (label) b.setAttribute('aria-label', label);
  b.onclick = fn;
  return b;
};
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const key = (s) => `${s.kind}:${s.id}`;
const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* almacenamiento bloqueado */ } };
const TRAIN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 18l-3 4M16 18l3 4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path fill="currentColor" fill-rule="evenodd" d="M12 1c5 0 7.500 3 8 7l.6 5.500A4 4 0 0 1 16.600 18H7.400a4 4 0 0 1-4-4.500L4 8c.5-4 3-7 8-7zM7.200 7l-.5 4h10.600l-.5-4z"/></svg>';
function badge(kind, line) {
  if (kind === 'tren') { // con un tren delante: la EMT también tiene C1, C2 y C3
    const b = el('span', `badge tren ${line.split(' ')[0].toLowerCase()}`, line);
    if (!byRoad(line)) b.insertAdjacentHTML('afterbegin', TRAIN);
    return b;
  }
  if (kind === 'amb') return el('span', 'badge amb', line);
  const b = el('span', `badge ${kind === 'bus' ? 'bus' : `metro l${line}`}`, line);
  if (kind === 'bus') b.style.background = busColor(line);
  return b;
}
const describe = (s) => `${s.kind === 'metro' ? 'Metro' : s.kind === 'tren' ? tr`Cercanías` : s.kind === 'amb' ? tr`MetroBus, parada ${s.id}` : tr`Bus, parada ${s.id}`}${s.lines ? ` · ${/,/.test(s.lines) ? tr`líneas` : tr`línea`} ${s.lines}` : ''}`;
const offline = () => navigator.onLine === false;
const clock = (m) => {
  const t = Math.floor(valenciaSeconds() / 60) + m;
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

const sections = { home: '#/', trip: '#/ir', near: '#/cerca' }; // secciones del menú
let stops = [];
// El recuadro que marca el control activo es para quien usa el teclado; tras un toque sobra, y algunos navegadores lo dejan puesto.
addEventListener('pointerdown', () => { document.documentElement.dataset.touch = ''; }, true);
addEventListener('keydown', (e) => { if (e.key === 'Tab' || (/^(Arrow|Home|End|Page|Enter|Escape| )/.test(e.key) && !e.target.matches?.('input[type=search]'))) delete document.documentElement.dataset.touch; }, true);
/* Favoritos traídos de la dirección anterior: #/traer/<lo guardado>. Solo si aquí no hay nada, para no pisarlo. */
if (location.hash.startsWith('#/traer/')) {
  let next = './';
  try {
    const old = JSON.parse(decodeURIComponent(location.hash.slice(8)));
    if (/^#\/(ir|parada|favoritas|cerca|plano)(\/|$)/.test(old.ir)) next += old.ir;
    if (!load(FAV_KEY, null) && !load(USUALS_KEY, null)) {
      for (const k of [FAV_KEY, LINES_KEY, TRIP_KEY, LAST_KEY, USUALS_KEY, USUAL_KEY]) if (JSON.parse(old[k] ?? 'null')) localStorage.setItem(k, old[k]);
      if (['light', 'dark'].includes(old.tema)) localStorage.setItem('tema', old.tema);
    }
  } catch { /* enlace incompleto: se empieza de cero */ }
  history.replaceState(null, '', next);
  location.reload();
}
// Lo guardado puede venir de un enlace: se descarta lo que no tenga la forma esperada.
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isStop = (s) => isObject(s) && KINDS.includes(s.kind) && typeof s.id === 'string' && typeof s.name === 'string';
const isEnd = (s) => isStop(s) || (isObject(s) && s.kind === 'place' && typeof s.id === 'string' && typeof s.name === 'string' && Number.isFinite(s.lat) && Number.isFinite(s.lon));
const listOf = (x, ok) => (Array.isArray(x) ? x.filter(ok) : []);
let favs = listOf(load(FAV_KEY, null), isStop);
const lines = [load(LINES_KEY, {})].find(isObject) ?? {}; // líneas y destinos elegidos en cada parada
for (const k of Object.keys(lines)) if (!Array.isArray(lines[k]) || !lines[k].every((x) => typeof x === 'string')) delete lines[k];
const savedTrip = load(TRIP_KEY, {});
if (savedTrip.mode === 'access') Object.assign(savedTrip, { mode: 'metro', access: true }); // hasta enero de 2027 «Metro accesible» era un medio más
const trip = Object.fromEntries(Object.entries(savedTrip).filter(([k, v]) => (k === 'access' ? v === true : k === 'mode' ? MODES.includes(v) : ['from', 'to'].includes(k) && isEnd(v))));
// El medio elegido vale para todo: lo que se busca y los favoritos. El de un enlace solo dura hasta salir de Trayectos.
if (trip.mode === 'rail' && !trainsOn()) trip.mode = 'metro';
let chosenMode = trip.mode ??= 'both';
for (const end of ['from', 'to']) if (trip[end] && !visible(trip[end])) delete trip[end];
function setMode(mode, keep) {
  if (keep) chosenMode = mode;
  trip.mode = mode;
  paintMode();
}
/** «Accesible» se guarda con el medio y vale para todos. */
const paintMode = createModeMenu({
  button: $('#mode'), box: $('#modes'), el, btn, state: () => trip,
  modes: [['both', trainsOn() ? tr`Metro, bus y tren` : tr`Metro y bus`], ...(trainsOn() ? [['rail', tr`Metro y tren`]] : []), ['metro', tr`Solo metro`], ['bus', tr`Solo bus`]],
  pick: (mode) => { setMode(mode, true); searchAgain(); },
  toggle: () => { trip.access = !trip.access; paintMode(); searchAgain(); },
});
function searchAgain() { saveTrip(); $('#plans').replaceChildren(); calculate(); renderUsual(); }
// «Mi ubicación» no se guarda: al volver a abrir la app ya no sería la misma.
const saveTrip = () => store(TRIP_KEY, { ...trip, mode: chosenMode, from: trip.from?.here ? undefined : trip.from, to: trip.to?.here ? undefined : trip.to });
let boards = []; // paradas visibles, con su hueco en pantalla
let planRun = 0;

const find = (kind, id) => stops.find((s) => s.kind === kind && s.id === id) ?? favs.find((s) => s.kind === kind && s.id === id);
const isFav = (s) => favs.some((f) => key(f) === key(s));
const saveFavs = () => store(FAV_KEY, favs);

/* Ajustes */
$('#settings').onclick = () => openSettings({ update: updateApp, trips: usuals.length && stops.length ? openUsuals : null });

/* Salidas */
function board(stop, limit, corner, look) {
  const list = el('div');
  const status = el('div', 'muted', tr`Cargando…`);
  const b = { stop, limit, list, status, busy: false };
  boards.push(b);
  const box = el('div', '', list, status);
  b.busy = true;
  const live = stop.kind === 'bus' ? () => fetchDepartures(stop) : stop.kind === 'tren' ? () => trainDepartures(stop.id) : stop.kind === 'amb' ? () => metrobusDepartures(stop.id) : LIVE_API ? () => fetchMetroLive(stop.id) : null;
  timetableBoard(stop, limit, badge, live, { get: () => lines[key(stop)], set: (list) => { if (list) lines[key(stop)] = list; else delete lines[key(stop)]; store(LINES_KEY, lines); }, look }).catch(() => null).then((t) => {
    b.busy = false;
    if (!boards.includes(b)) return;
    if (!t) { refreshBoards(); return; } // sin horario por fechas: solo las próximas salidas
    b.slider = t;
    box.replaceChildren(t.body, t.status);
    corner.append(t.day);
    t.start();
  });
  return box;
}
function row(kind, d) {
  const dest = el('div', 'dest', d.dest, d.note ? el('div', 'muted', d.note) : null);
  const [main, under] = d.minutes == null ? [d.time] : lead(d.minutes, d.time);
  const when = el('div', 'when', main);
  if (under) when.append(el('small', '', under));
  return el('div', 'dep', badge(kind, d.line), dest, when);
}
async function refreshBoards() {
  await Promise.all(boards.map(async (b) => {
    if (b.busy) return;
    if (b.slider) { await b.slider.tick(); return; }
    b.busy = true;
    try {
      const { deps, message } = await fetchDepartures(b.stop);
      b.list.replaceChildren(...deps.slice(0, b.limit).map((d) => row(b.stop.kind, d)));
      b.status.textContent = `${deps.length ? '' : `${message || tr`Sin salidas previstas ahora mismo`}. `}${b.stop.kind === 'metro' ? tr`Horario previsto, sin retrasos. Consultado a las ${clock(0)}` : tr`Actualizado a las ${clock(0)}`}`;
    } catch {
      // No se dejan minutos antiguos en pantalla: parecerían actuales.
      b.list.replaceChildren();
      b.status.textContent = offline() ? tr`Sin conexión. Se actualizará al volver la señal.` : tr`No se han podido cargar las salidas. Se reintentará solo.`;
    } finally { b.busy = false; }
  }));
}

const WARN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4L2.8 20h18.4zM12 10v4.5M12 17.2v.3"/></svg>';
const accessCard = createAccess({ el, btn, warn: WARN });
/**
 * Un recuadro por aviso que afecte a la parada; nada si no hay. Con líneas elegidas en ella, los avisos que solo tocan a las demás
 * no salen (`other`) mientras no se pulse «Ver todas»; los de la parada o de toda la red interesan siempre.
 */
function notices(s) {
  const box = el('div', 'notices');
  let list = [];
  let seen = null; // «línea|destino» a la vista, o null si son todas
  const mark = () => {
    const own = seen && new Set(seen.map((x) => lineOf(x.split('|')[0])));
    [...box.children].forEach((b, i) => b.classList.toggle('other', !!own && !list[i].here && !list[i].every && !list[i].lines.some((l) => own.has(l))));
  };
  alertsFor(s).then((found) => { list = found; box.append(...list.map((a) => notice(a, a.here ? tr`Aviso sobre esta parada` : alertWhen(a) || tr`Aviso`))); mark(); }, () => {}); // sin respuesta no se dice nada: los horarios siguen valiendo
  return { box, look: (ids) => { seen = ids; mark(); } };
}
const SIGNS = 4; // líneas que se dibujan en un aviso; las demás se cuentan y salen al tocarlo
/** Aviso con las líneas a las que afecta delante del texto, para no tener que tocarlo. */
function notice(a, label) {
  const b = btn('', () => openNotice(a), 'notice');
  b.innerHTML = WARN;
  const cut = a.lines.length > SIGNS + 1 ? SIGNS : SIGNS + 1;
  const signs = a.every ? [] : a.lines.slice(0, cut).map((l) => badge(a.kind, l));
  if (!a.every && a.lines.length > cut) signs.push(el('strong', '', `+${a.lines.length - cut}`));
  const text = a.every ? `${tr`Todas las líneas`} · ${label}` : label;
  b.append(el('span', '', signs.length ? el('span', 'signs', ...signs) : null, el('strong', '', text), ` · ${a.title}`));
  const which = a.lines.length > 1 ? tr`Aviso en las líneas ${new Intl.ListFormat(locale).format(a.lines)}` : tr`Aviso en la línea ${a.lines[0]}`;
  b.setAttribute('aria-label', `${a.every ? text : `${which}. ${label}`}. ${a.title}`);
  return b;
}
const SHOWN = 2; // avisos que caben en una tarjeta; el resto, al tocar
/** Avisos que tocan a un viaje, en `box`. Devuelve cuántos hay; sin respuesta no se dice nada. */
async function planNotices(box, p, at, later) {
  const list = await alertsForPlan(p, at, later).catch(() => []);
  const label = (a) => (a.here ? tr`Aviso sobre tu parada` : alertWhen(a) || tr`Aviso`);
  const all = list.map((a) => notice(a, label(a)));
  const rest = all.splice(list.length > SHOWN + 1 ? SHOWN : SHOWN + 1);
  const more = rest.length ? btn(tr`Ver ${rest.length} avisos más`, () => more.replaceWith(...rest), 'moreNotices') : null;
  box.replaceChildren(...[...all, more].filter(Boolean));
  return list.length;
}
/* Días en que cambia el servicio: una línea en Trayectos con el más cercano y, al tocarla, todos los de las próximas dos semanas */
const SOON = 3; // días de antelación con los que se avisa; la lista llega más lejos
const dayTitle = ({ date, name }) => {
  const left = dayDiff(date, valenciaNow().date);
  const full = dayName(date, { weekday: 'long', day: 'numeric' }).replace(',', '');
  const near = left === 0 ? tr`Hoy` : left === 1 ? tr`Mañana` : '';
  const text = [near || full, name || (near && full)].filter(Boolean).join(', ');
  return text[0].toUpperCase() + text.slice(1);
};
let dayRun = 0;
/** `date`: el día elegido para viajar; sin él, lo que viene. Con un trayecto abierto para ahora solo importa si hoy el horario puede no cumplirse. */
async function renderDays(date) {
  const run = ++dayRun;
  const box = $('#dayNote');
  const days = await specialDays().catch(() => []);
  if (run !== dayRun) return;
  const today = valenciaNow().date;
  const d = date ? days.find((x) => x.date === date) : detail ? days.find((x) => x.date === today && x.items.some((i) => i.unsure)) : days.find((x) => dayDiff(x.date, today) <= SOON);
  box.hidden = !d;
  if (!d) { box.replaceChildren(); return; }
  const b = btn('', () => openDays(days), `dayNote${d.strike ? ' strike' : ''}`);
  b.innerHTML = d.strike ? WARN : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 2.800v4M16 2.800v4"/></svg>';
  b.append(el('span', '', el('strong', '', dayTitle(d)), el('span', '', d.items.map((i) => i.text).join(' · '))));
  box.replaceChildren(b);
}
function openDays(days) {
  const dialog = el('dialog', 'days special');
  dialog.setAttribute('aria-label', tr`Días con cambios`);
  const item = (i) => {
    const link = i.url ? el('a', '', i.kind === 'bus' ? tr`Ver en la web de la EMT` : tr`Ver en la web de Metrovalencia`) : null;
    if (link) Object.assign(link, { href: i.url, target: '_blank', rel: 'noopener' });
    return el('div', 'dayItem', el('div', '', i.text), i.title ? el('div', 'muted', i.when ? `${i.title} · ${i.when}` : i.title) : null,
      i.unsure ? el('div', 'muted', tr`El horario de la app puede no cumplirse.`) : null, link);
  };
  dialog.append(el('h2', '', tr`Días con cambios`), el('ul', '', ...days.map((d) => el('li', d.strike ? 'strike' : '', el('h3', '', dayTitle(d)), ...d.items.map(item)))),
    el('p', 'muted', tr`Próximas dos semanas. Los horarios de festivo y de noche ya están en la app.`), btn(tr`Cerrar`, () => dialog.close()));
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
function openNotice(a) {
  const dialog = el('dialog', 'days');
  dialog.setAttribute('aria-label', tr`Aviso`);
  const link = a.url ? el('a', 'btn main', a.kind === 'bus' ? tr`Ver el recorrido en la web de la EMT` : a.kind === 'tren' ? tr`Ver en la web de Renfe` : tr`Ver en la web de Metrovalencia`) : null;
  if (link) Object.assign(link, { href: a.url, target: '_blank', rel: 'noopener' });
  dialog.append(...[el('h2', '', a.title), el('div', 'chain', ...a.lines.map((l) => badge(a.kind, l))),
    alertWhen(a) ? el('strong', '', alertWhen(a)) : null, a.detail ? el('p', 'noticeText', a.detail) : null, link, btn(tr`Cerrar`, () => dialog.close())].filter(Boolean));
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

/* Trayectos favoritos: los tres primeros, en tarjeta con todo el detalle; los demás, en una línea cada uno */
const CARDS = 3;
let usuals = listOf(load(USUALS_KEY, null) ?? [load(USUAL_KEY, null)], (u) => isObject(u) && isEnd(u.from) && isEnd(u.to))
  .map(({ from, to, via }) => ({ from, to, ...(typeof via === 'string' && { via }) })); // en el orden de la persona; `via`: estación donde prefiere cambiar
const shownUsuals = () => usuals.filter((u) => visible(u.from) && visible(u.to)); // sin los de Cercanías, si están quitadas
let ranked = null; // { at, me, list: [{ u, back, flipped }] }: orden y sentido, hasta que pasa media hora o se cambia de sitio
let usualRun = 0;
if (usuals.length) { delete trip.from; delete trip.to; } // con favoritos, al abrir la app se ven ellos y no el último viaje
const sameTrip = (a, b) => a && b && [a.from, a.to].map((s) => s && key(s)).sort().join() === [b.from, b.to].map((s) => s && key(s)).sort().join();
/**
 * Con ubicación, cada trayecto sale del extremo que se tiene más a mano y va primero el que empieza más cerca. Sin ella, tal como se guardó.
 * Los que salen del mismo sitio, en el orden de la persona. `flips`: sentidos cambiados a mano, que se respetan.
 */
function rankUsuals(me, flips) {
  return byOrder(shownUsuals().map((u) => {
    const [a, b] = me ? [metres(me, u.from), metres(me, u.to)] : [0, 0];
    const by = flips.get(u);
    return { u, back: by ?? b < a, flipped: by != null, far: Math.round(Math.min(a, b) / 400) };
  }));
}
const byOrder = (list) => list.sort((x, y) => x.far - y.far || usuals.indexOf(x.u) - usuals.indexOf(y.u));
/** Transbordo preferido entre dos sitios, en los dos sentidos: el del favorito, si lo es. */
const viaOf = (from, to) => usuals.find((u) => sameTrip(u, { from, to }))?.via;
const flipUsual = (r) => { r.back = !r.back; r.flipped = true; renderUsual(); };
const endsOf = ({ u, back }) => (back ? [u.to, u.from] : [u.from, u.to]).map((x) => find(x.kind, x.id) ?? x);
/**
 * Al pasar de la pantalla de trayectos a los viajes de uno se añade un paso al historial, para que «atrás» vuelva a ella y no salga de la app.
 * La dirección no cambia: cada paso se distingue por su `state`. Los que no llevan (enlaces, otras secciones) vuelven a donde se estaba.
 */
function enterTrip() {
  if (view !== 'trip' || history.state?.trip === 'plans') return;
  history.replaceState({ trip: 'list', y: scrollY }, '');
  history.pushState({ trip: 'plans' }, '');
}
let left = null; // viaje del que se ha salido con «atrás», por si se vuelve con «adelante»
addEventListener('popstate', onStep);
function onStep({ state }) {
  if (state?.trip === 'list') {
    if (trip.from && trip.to) left = { from: trip.from, to: trip.to };
    delete trip.from; delete trip.to;
    $('#when').value = 'now'; $('#whenAt').hidden = true;
    editing = false;
  } else if (state?.trip === 'plans' && left && !trip.from && !trip.to) Object.assign(trip, left);
  else return;
  saveTrip();
  if (view !== 'trip' || !location.hash.startsWith('#/ir')) return; // al cambiar de sección lo pinta route()
  renderTrip();
  if (!detail) renderUsual();
  scrollTo(0, state.y ?? 0);
}
/** La X del detalle de un trayecto: lo mismo que «atrás». Si se ha llegado por un enlace o desde una parada, debajo no hay lista a la que volver y se pone aquí. */
$('#tripClose').onclick = () => {
  if (history.state?.trip === 'plans') { history.back(); return; }
  history.replaceState({ trip: 'list' }, '');
  onStep({ state: history.state });
};
$('#tripEdit').onclick = () => { editing = true; renderTrip(); };
function openUsual(r) {
  const [from, to] = endsOf(r);
  if (!trip.from || !trip.to) enterTrip();
  Object.assign(trip, { from, to });
  saveTrip();
  $('#when').value = 'now'; $('#whenAt').hidden = true;
  renderTrip();
}
/** Estrella rellena, siempre a la derecha: al tocarla se quita el trayecto, con unos segundos para deshacerlo. */
function usualStar(r) {
  const [from, to] = endsOf(r);
  const b = btn('', () => {
    const before = { usuals, list: ranked.list };
    usuals = usuals.filter((u) => u !== r.u);
    ranked.list = ranked.list.filter((x) => x !== r);
    store(USUALS_KEY, usuals);
    usualToggle();
    renderUsual();
    const box = $('#usualUndo');
    const hide = () => { clearTimeout(undoTimer); box.hidden = true; };
    box.replaceChildren(el('span', '', tr`Trayecto quitado`), btn(tr`Deshacer`, () => {
      hide();
      usuals = before.usuals;
      ranked = { ...ranked, at: Date.now(), list: before.list };
      store(USUALS_KEY, usuals);
      usualToggle();
      renderUsual();
    }));
    box.hidden = false;
    clearTimeout(undoTimer);
    undoTimer = setTimeout(hide, 8000);
  }, 'star', tr`Quitar de favoritos el trayecto de ${nameOf(from)} a ${nameOf(to)}`);
  b.setAttribute('aria-pressed', 'true');
  b.innerHTML = $('#usualSet svg').outerHTML;
  return b;
}
let undoTimer = 0;
function usualRow(r, run) {
  const [from, to] = endsOf(r);
  const row = btn('', () => openUsual(r), 'usualRow', tr`Ver el trayecto de ${nameOf(from)} a ${nameOf(to)}`);
  const lines = el('span', 'chain');
  const time = el('span', 'usualTime muted', '…');
  const names = el('span', 'usualNames');
  names.append(el('strong', '', tr`A ${nameOf(to)}`), el('span', 'muted', tr`Desde ${nameOf(from)}`));
  row.append(names, el('span', 'usualWhen', lines, time)); // juntos: si no caben al lado del nombre, pasan debajo
  const fill = async () => {
    const plans = await soonPlans(from, to, trip.mode).catch(() => []);
    if (run !== usualRun) return;
    const p = plans.find((x) => x.confirmed);
    if (!p) { lines.replaceChildren(); time.className = 'usualTime muted'; time.textContent = tr`Sin viajes`; return; }
    const rides = p.legs.filter((l) => l.mode !== 'walk');
    lines.replaceChildren(...rides.map((l) => badge(l.mode, l.line)));
    const warned = alertsForPlan(p).then((list) => {
      if (!list.length) return;
      const mark = el('span', 'rowWarn');
      mark.innerHTML = WARN;
      mark.setAttribute('role', 'img');
      mark.setAttribute('aria-label', tr`Con avisos`);
      // Delante de la primera línea afectada.
      const i = rides.findIndex((l) => list.some((a) => a.kind === l.mode && lineOf(String(l.line)).split('/').some((x) => a.lines.includes(x))));
      lines.insertBefore(mark, lines.children[Math.max(0, i)]);
    }, () => {});
    time.className = 'usualTime';
    const { walk, m, time: at } = exit(p);
    const [main, under] = lead(m, at);
    time.replaceChildren(el('strong', '', main), el('span', 'muted', walk ? tr`Sal ${under}` : tr`Sale ${under}`));
    await atMost(warned);
  };
  const item = el('div', 'usualItem');
  item.append(row, btn('⇅', () => flipUsual(r), 'flip', tr`Cambiar el sentido: de ${nameOf(to)} a ${nameOf(from)}`), usualStar(r));
  return { node: item, fill };
}
/** Los avisos ya pedidos se ponen a la vez que las horas, para que la tarjeta no dé saltos; si tardan, aparecen después. */
const atMost = (p) => Promise.race([p, new Promise((ok) => { setTimeout(ok, 1500); })]);
const wayOfTrip = (r) => [trip.mode, !!trip.access, r.u.via, ...endsOf(r).map(key)].join(' ');
/** Pinta una lista de favoritos. Mientras llegan las horas nuevas se dejan las anteriores del mismo trayecto. */
async function renderList(box, list, make, run) {
  box.hidden = !list.length;
  const old = new Map([...box.children].map((n) => [n.dataset.way, n]));
  const items = list.map((r) => {
    const item = make(r, run);
    item.node.dataset.way = wayOfTrip(r);
    return { ...item, shown: old.get(item.node.dataset.way) ?? item.node };
  });
  const now = [...box.children];
  if (now.length !== items.length || items.some((x, i) => x.shown !== now[i])) box.replaceChildren(...items.map((x) => x.shown));
  await Promise.all(items.map(async (x) => {
    await x.fill();
    if (run === usualRun && x.shown !== x.node) x.shown.replaceWith(x.node);
  }));
}
/** Ventana de los favoritos: su orden y el transbordo preferido de cada uno. Se abre desde Trayectos y desde los ajustes. */
const openUsuals = () => openOrder({
  title: tr`Trayectos favoritos`,
  extra: ({ u }) => {
    const [from, to] = endsOf(ranked?.list.find((r) => r.u === u) ?? { u });
    const b = btn('', () => openVia({
      from, to, via: u.via, nameOf, stationName, find: () => changeStations(from, to, stops),
      onPick: (id) => { if (id) u.via = id; else delete u.via; store(USUALS_KEY, usuals); draw(); renderUsual(); if (view === 'trip') renderTrip(); else if (view === 'guide') guide.show(stops); },
    }), 'viaSet');
    const draw = () => b.replaceChildren(tr`Transbordo`, el('strong', '', u.via ? stationName(u.via) : tr`Sin preferencia`));
    draw();
    return b;
  },
  help: usuals.length > 1 ? tr`Arrastra cada trayecto a su sitio. Con ubicación activada, aparecen primero los trayectos que salen de donde estás. Si eliges transbordo preferido, estas conexiones también aparecen primero, y las demás debajo.` : tr`Trayectos con tu transbordo preferido aparecerán primero, y los demás debajo.`,
  favs: usuals.map((u) => {
    const [from, to] = endsOf(ranked?.list.find((r) => r.u === u) ?? { u });
    return { u, name: tr`A ${nameOf(to)}`, from: tr`Desde ${nameOf(from)}` };
  }),
  describe: (x) => x.from,
  onChange: (list) => {
    usuals = list.map((x) => x.u);
    store(USUALS_KEY, usuals);
    $('#usualUndo').hidden = true;
    if (ranked) byOrder(ranked.list);
    renderUsual();
  },
});
$('#usualOrder').onclick = openUsuals;
/** Cuando no hay viajes: si es por el medio elegido, lo dice. */
const noTrips = (mode) => {
  if (trip.access) return tr`No se han encontrado viajes accesibles ahora mismo.`;
  if (mode === 'both') return tr`No se han encontrado viajes ahora mismo.`;
  if (mode === 'rail') return tr`No se han encontrado viajes en metro ni en tren ahora mismo. Prueba con Metro, bus y tren.`;
  const only = mode;
  return trainsOn() ? tr`No se han encontrado viajes solo en ${only} ahora mismo. Prueba con Metro, bus y tren.` : tr`No se han encontrado viajes solo en ${only} ahora mismo. Prueba con Metro y bus.`;
};
const leaveAt = (walk, time) => (walk ? tr`Sal a las ${time}` : tr`Sale a las ${time}`);
/** Hora a la que sale la persona: { walk: min andando hasta la primera parada, m: minutos que faltan, time }. Sin andar es la del metro o el bus. */
function exit(p) {
  const first = p.legs.find((l) => l.mode !== 'walk');
  const walk = p.legs[0].mode === 'walk' ? p.legs[0].min : 0;
  const m = first.dep - walk;
  return { walk, m, time: p.base != null ? hhmm(p.base + m) : walk || !first.time ? clock(m) : first.time };
}
/** Cuándo se sale: lo que destaca y, en pequeño, lo demás. Andando hay que salir antes que el metro o el bus. */
function leaving(p) {
  const { walk, m, time } = exit(p);
  if (p.base != null) return [leaveAt(walk, time)]; // para otra hora no se cuenta lo que falta
  if (p.legs.find((l) => l.mode !== 'walk').dep == null) return [tr`Sin hora confirmada`];
  if (walk && m <= 0) return [tr`Sal ya`];
  const [main, under] = lead(m, time);
  return [m <= 0 ? tr`Sale ahora` : main === time ? leaveAt(walk, time) : walk ? tr`Sal en ${main}` : tr`Sale en ${main}`, el('small', '', main === time ? under : leaveAt(walk, time))];
}
/** Tarjeta con todo el detalle: cuándo se sale, cuándo se llega y las salidas siguientes. */
function usualCard(r, run) {
  const [from, to] = endsOf(r);
  const line = el('div', 'usualLine', el('span', 'muted', tr`Calculando…`));
  const then = el('div', 'muted');
  const way = el('ol', 'way');
  const pass = btn('', () => { location.hash = `#/tarjetas/${pass.dataset.zone}`; }, 'pass');
  pass.hidden = true;
  const warnings = el('div', 'notices');
  const open = btn('', () => openUsual(r), 'usualOpen', tr`Ver el trayecto de ${nameOf(from)} a ${nameOf(to)}`);
  open.append(el('h3', '', tr`A ${nameOf(to)}`), el('div', 'muted', tr`Desde ${nameOf(from)}`), line, way, then);
  const fill = async () => {
    const plans = await soonPlans(from, to, trip.mode).catch(() => []);
    if (run !== usualRun) return;
    const p = plans.find((x) => x.confirmed);
    if (!p) { line.replaceChildren(el('span', 'muted', noTrips(trip.mode))); return; }
    const [main, under] = leaving(p);
    line.replaceChildren(el('strong', '', main, el('small', '', under ? tr`${under.textContent} · llegas ${clock(p.arrive)}` : tr`Llegas ${clock(p.arrive)}`)));
    way.replaceChildren(...waySteps(p));
    const warned = planNotices(warnings, p);
    zonesReady.then(() => {
      const text = ticketText(p);
      pass.hidden = !text;
      pass.textContent = text;
      pass.dataset.zone = (text && zoneOf(p, zones)?.replace('A o B', 'A')) || '';
    });
    const { date, minute } = valenciaNow();
    const now = exit(p);
    const mine = preferred(plans, r.u.via); // si este cumple la preferencia, los siguientes también, y son los mismos que salen al abrir el trayecto
    const later = mine.has(p) ? plans.filter((x) => mine.has(x)).sort((a, b) => exit(a).m - exit(b).m) : await planLater(from, to, { date, minute }, trip.mode).then(onlyOpen).catch(() => []);
    if (run !== usualRun) return;
    const next = later.map(exit).filter((x, i, all) => x.m > now.m + 2 && x.time !== all[i - 1]?.time).slice(0, 3);
    const times = new Intl.ListFormat(locale, { type: 'disjunction' }).format(next.map((x) => x.time));
    await atMost(warned);
    if (next.length) then.textContent = mine.has(p) ? (next.some((x) => x.walk) ? tr`Después, por ${stationName(r.u.via)}, sal a las ${times}` : tr`Después, por ${stationName(r.u.via)}, sale a las ${times}`) : next.some((x) => x.walk) ? tr`Después, sal a las ${times}` : tr`Después sale a las ${times}`;
  };
  return { node: el('article', 'card usualCard', open, btn('⇅', () => flipUsual(r), 'flip', tr`Cambiar el sentido: de ${nameOf(to)} a ${nameOf(from)}`), usualStar(r), warnings, pass), fill };
}
async function renderUsual() {
  const some = shownUsuals().length;
  $('#usualHead').hidden = !some;
  if (!some) { for (const id of ['#usual', '#usualMore']) { $(id).replaceChildren(); $(id).hidden = true; } usualRun++; return; }
  if (!stops.length) return;
  const run = ++usualRun;
  const me = await soon();
  if (run !== usualRun) return;
  const old = ranked && Date.now() - ranked.at > 30 * 60000;
  if (!ranked || old || ranked.me !== me) {
    // Si la posición solo ha llegado tarde, lo que se haya cambiado a mano mientras tanto sigue igual.
    const flips = new Map(ranked && !old && !ranked.me ? ranked.list.filter((r) => r.flipped).map((r) => [r.u, r.back]) : []);
    ranked = { at: Date.now(), me, list: rankUsuals(me, flips) };
  }
  await Promise.all([renderList($('#usual'), ranked.list.slice(0, CARDS), usualCard, run), renderList($('#usualMore'), ranked.list.slice(CARDS), usualRow, run)]);
}
function usualToggle() {
  const b = $('#usualSet');
  const ready = trip.from && trip.to && !trip.from.here && !trip.to.here && key(trip.from) !== key(trip.to);
  b.hidden = !ready || editing;
  const on = ready && usuals.some((u) => sameTrip(u, trip));
  b.setAttribute('aria-pressed', !!on);
  b.setAttribute('aria-label', tr`Trayecto favorito`);
}

const redraw = () => { renderHome(); refreshBoards(); };
/** `what`: { at } para las paradas cerca de un sitio, o { proposed } para las de un enlace. */
function setup(what) {
  if (!stops.length) return;
  openSetup({ stops, favs, describe, ...what, onSave: (list) => { favs = list; removed = null; saveFavs(); if (view === 'home') redraw(); else location.hash = '#/'; } });
}
/** Lo que trae un enlace del conector: se enseña y solo se guarda si se confirma. */
function importLink(hash) {
  openImport({
    data: readLink(hash), stops, favs, getUsuals: () => usuals, describe,
    onSave: ({ trips, stops: added, places, commit, undo }) => {
      const before = { favs, usuals };
      commit(); // los lugares; si uno cambia de dirección, cambia también en los trayectos
      const apply = (newFavs, newUsuals) => {
        favs = newFavs; usuals = newUsuals; removed = null; ranked = null;
        saveFavs();
        store(USUALS_KEY, usuals);
      };
      apply([...favs, ...added], [...usuals, ...trips]);
      const to = trips.length || places ? '#/ir' : '#/';
      if (trips.length) { delete trip.from; delete trip.to; saveTrip(); } // para que se vean los favoritos y no el último viaje
      const go = () => { if (location.hash === to) route(); else location.hash = to; };
      go();
      const note = $('#savedNote');
      const hide = () => { clearTimeout(savedTimer); note.hidden = true; };
      const what = amounts({ places, trips: trips.length, stops: added.length });
      note.replaceChildren(el('span', '', tr`Guardado: ${what}`), btn(tr`Deshacer`, () => { hide(); undo(); apply(before.favs, before.usuals); go(); }));
      note.hidden = false;
      clearTimeout(savedTimer);
      savedTimer = setTimeout(hide, 10000);
    },
  });
}
let savedTimer = 0;
/* Recién recuperada una copia de seguridad: se dice y se puede deshacer. */
const restored = justRestored();
if (restored) {
  const note = $('#savedNote');
  note.replaceChildren(el('span', '', restored.what ? tr`Copia recuperada: ${restored.what}` : tr`Copia recuperada`), btn(tr`Deshacer`, restored.undo));
  note.hidden = false;
  savedTimer = setTimeout(() => { note.hidden = true; restored.done(); }, 20000);
}
let removed = null; // última favorita quitada, para poder deshacer
function goTrip(end, s) {
  trip[end] = s;
  if (trip.from && trip.to && key(trip.from) === key(trip.to)) delete trip[end === 'from' ? 'to' : 'from'];
  saveTrip();
  location.hash = '#/ir';
}
/** Opciones de una favorita: al tocar su nombre o el botón ⋯. */
function cardMenu(s) {
  const i = favs.findIndex((f) => key(f) === key(s));
  const dialog = el('dialog', 'days');
  dialog.setAttribute('aria-label', tr`Opciones de ${s.name}`);
  const item = (text, fn) => el('li', '', btn(text, () => { dialog.close(); fn(); }));
  /** Con las paradas por cercanía, en gris: al tocarla dice dónde se cambia. */
  const noOrder = () => {
    const why = el('p', 'muted why');
    why.setAttribute('role', 'status');
    const b = btn(tr`Ordenar paradas`, () => { why.textContent = tr`Ahora van por cercanía. Se cambia en ajustes.`; }, 'off');
    b.setAttribute('aria-disabled', 'true');
    return el('li', '', b, why);
  };
  dialog.append(el('h2', '', s.name), el('ul', '',
    item(tr`Salir de aquí`, () => goTrip('from', s)),
    item(tr`Ir aquí`, () => goTrip('to', s)),
    favs.length > 1 ? nearestFirst() ? noOrder() : item(tr`Ordenar paradas`, () => openOrder({ favs, describe, onChange: (list) => { favs = list; removed = null; saveFavs(); redraw(); } })) : null,
    item(tr`Quitar de favoritas`, () => { removed = { s, i }; favs.splice(i, 1); saveFavs(); redraw(); })), btn(tr`Cerrar`, () => dialog.close()));
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
/** Paradas cerca de donde estás, para guardarlas. */
async function aroundMe() {
  const status = $('#qStatus');
  status.textContent = tr`Buscando tu ubicación…`;
  try {
    const at = await whereAmI();
    status.textContent = '';
    setup({ at });
  } catch (e) { status.textContent = e.message; }
}
const shownFavs = () => favs.filter(visible); // sin las de Cercanías, si están quitadas
/** Las favoritas en el orden elegido en los ajustes. El orden puesto a mano no se pierde. */
function orderedFavs() {
  const favs = shownFavs();
  if (!nearestFirst()) return favs;
  const me = position();
  const far = (s) => (Number.isFinite(s.lat) ? metres(me, s) : Infinity);
  return favs.map((s) => [s, far(s)]).sort((a, b) => (a[1] === b[1] ? 0 : a[1] - b[1])).map(([s]) => s);
}
const orderNow = () => orderedFavs().map(key).join();
let shownOrder = '';
let handled = false; // se han tocado las tarjetas desde que se pintaron: no se mueven solas
$('#favs').addEventListener('pointerdown', () => { handled = true; }, true);
function renderHome() {
  boards = [];
  shownOrder = orderNow();
  handled = false;
  const cards = orderedFavs().map((s) => {
    const title = btn('', () => cardMenu(s), 'open', tr`Opciones de ${s.name}`);
    title.append(el('h2', '', s.name), el('div', 'muted', describe(s)));
    title.oncontextmenu = (e) => { e.preventDefault(); if (!document.querySelector('dialog[open]')) cardMenu(s); }; // mantener pulsado
    const corner = el('div', 'corner', btn('⋯', () => cardMenu(s), 'dots', tr`Opciones de ${s.name}`));
    const warnings = notices(s);
    return el('article', 'card', el('div', 'top', title, corner), warnings.box, board(s, 4, corner, warnings.look));
  });
  const undo = removed && !isFav(removed.s) && el('div', 'card undo', el('span', '', tr`Has quitado ${removed.s.name}.`),
    btn(tr`Deshacer`, () => { favs.splice(removed.i, 0, removed.s); removed = null; saveFavs(); redraw(); }));
  $('#favs').replaceChildren(...[undo, ...cards].filter(Boolean),
    ...(shownFavs().length ? [] : [el('div', 'card welcome', el('h2', '', tr`Empieza por tus paradas`), el('p', 'muted', tr`Búscalas arriba por su nombre o escribe una dirección para ver las que tiene cerca. También puedes partir de donde estás.`), btn(tr`Ver paradas cerca de mí`, aroundMe, 'main'))]));
}

/** Cierra la ficha de una parada y vuelve a donde se estaba. Si la app se ha abierto en ella, a Paradas. */
function closeStop() {
  const b = btn('', () => { if (history.state?.direct) location.replace('#/'); else history.back(); }, 'close', tr`Cerrar`);
  b.innerHTML = $('#tripClose').innerHTML;
  return b;
}
function renderStop(kind, id) {
  boards = [];
  const s = find(kind, id);
  const box = $('#stop');
  if (!s) { box.replaceChildren(el('p', 'muted', stops.length ? tr`No se encuentra esa parada.` : tr`Cargando parada…`)); return; }
  const go = (end) => () => goTrip(end, s);
  const fav = btn(isFav(s) ? tr`Quitar de favoritas` : tr`Añadir a favoritas`, () => {
    favs = isFav(s) ? favs.filter((f) => key(f) !== key(s)) : [...favs, s];
    saveFavs();
    fav.textContent = isFav(s) ? tr`Quitar de favoritas` : tr`Añadir a favoritas`;
  });
  const corner = el('div', 'corner');
  const warnings = notices(s);
  box.replaceChildren(
    el('div', 'subHead', el('div', '', el('h2', '', s.name), el('div', 'muted', describe(s))), closeStop()),
    el('div', 'actions stopActions', btn(tr`Salir de aquí`, go('from'), 'main'), btn(tr`Ir aquí`, go('to')), fav),
    el('article', 'card', el('div', 'top', el('div', 'muted', tr`Salidas`), corner), warnings.box, board(s, 7, corner, warnings.look)),
    ...accessCard(s),
  );
}

/* Buscador, compartido por las tres casillas */
function matches(text) {
  const q = norm(text);
  const words = q.split(/\s+/);
  const score = (s) => (s.id === q && isBus(s.kind) ? 0 : norm(s.name).startsWith(q) ? 1 : 2) + (s.kind === 'bus' ? 0.5 : s.kind === 'amb' ? 0.6 : 0);
  return stops.filter((s) => {
    const lines = norm(s.lines).split(/[^a-z0-9]+/);
    return words.every((w) => norm(s.name).includes(w) || (isBus(s.kind) && s.id === w) || lines.includes(w));
  }).sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name, 'es'));
}
const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg>';
/** Guarda o quita una favorita sin salir del buscador. */
function star(s) {
  const b = btn('', () => {
    favs = isFav(s) ? favs.filter((f) => key(f) !== key(s)) : [...favs, s];
    removed = null;
    saveFavs();
    paint();
    redraw();
  }, 'star');
  const paint = () => {
    b.setAttribute('aria-pressed', isFav(s));
    b.setAttribute('aria-label', isFav(s) ? tr`Quitar ${s.name} de favoritas` : tr`Guardar ${s.name} en favoritas`);
  };
  b.innerHTML = STAR;
  paint();
  return b;
}
/** Estrella de una dirección: la guarda en «Mis lugares» con un nombre o, si ya está, deja cambiarlo. */
function placeStar(name, id, locate, onSave) {
  const old = savedAt(id);
  const b = btn('', async () => {
    b.disabled = true;
    try { const at = await locate(); openPlace({ old: savedAt(at.id), at, onSave }); } catch { /* lo dice la fila */ }
    b.disabled = false;
  }, 'star', old ? tr`Cambiar ${old.name}` : tr`Guardar ${street(name)} en mis lugares`);
  b.setAttribute('aria-pressed', !!old);
  b.innerHTML = STAR;
  return b;
}
/** Con `places` también busca calles y lugares, y al entrar ofrece tus lugares, tu ubicación y tus favoritas (salvo en el buscador de inicio, «home»). */
function finder(input, onPick, onEdit = () => {}, places = false) {
  const out = input.closest('.field').querySelector('.results');
  const option = (s) => {
    const b = btn('', () => { out.hidden = true; onPick(s); });
    b.append(el('strong', '', s.name), el('div', 'muted', describe(s)));
    return places === 'home' ? el('li', 'starred', b, star(s)) : el('li', '', b);
  };
  const say = (text) => el('li', '', el('p', 'muted', text));
  /** Sitio cuya posición hay que averiguar antes de elegirlo. */
  const pending = (name, rawDetail, locate, found) => {
    const detail = street(rawDetail);
    const text = el('div', 'muted', detail);
    const find = async () => {
      text.textContent = tr`Buscando…`;
      try { const p = await locate(); text.textContent = detail; return p; } catch (e) { text.textContent = e.message.length > 25 ? e.message : tr`No se ha podido situar. Prueba con otra dirección.`; throw e; }
    };
    const b = btn('', () => find().then(pick, () => {}));
    b.append(el('strong', '', street(name)), text, ...(places === 'home' ? [el('span', 'nearby', tr`Ver paradas cerca`)] : []));
    if (!found) return el('li', '', b);
    // Al guardarla desde un origen o un destino, queda además puesta; en el buscador de paradas solo se guarda.
    const id = found.at && `${found.at.lat.toFixed(6)},${found.at.lon.toFixed(6)}`;
    return el('li', 'starred', b, placeStar(name, id, find, places === 'home' ? () => show() : pick));
  };
  const pick = (p) => { out.hidden = true; onPick(p); };
  const mine = (p) => {
    const b = btn('', () => pick(p));
    b.append(el('strong', '', p.name), el('div', 'muted', street(p.detail)));
    return el('li', '', b);
  };
  const offer = () => {
    if (!places || places === 'home') { out.hidden = true; return; }
    out.replaceChildren(el('li', '', placeChips(pick)), ...(input.id === 'goal' ? [] : [pending(tr`Mi ubicación`, tr`Usa el GPS del móvil`, whereAmI)]), ...(shownFavs().length ? [say(tr`Tus favoritas`), ...shownFavs().map(option)] : []));
    out.hidden = !out.children.length;
  };
  const search = placeSearch(
    (found) => { out.querySelector('.wait')?.replaceWith(...(found.length ? [say(tr`Calles y lugares`), ...found.map((p) => pending(p.name, p.detail, () => toPlace(p), p))] : [])); if (!out.children.length) out.append(say(tr`No se encuentra. Prueba a añadir el municipio.`)); },
    () => { out.querySelector('.wait')?.replaceWith(say(tr`El buscador de direcciones no responde.`)); },
  );
  const show = (all) => {
    if (!input.value.trim()) { offer(); return; }
    const hits = stops.length ? matches(input.value) : [];
    const enough = input.value.trim().length >= 4;
    const max = places === 'home' ? (enough && !all ? 5 : 40) : places ? 5 : 20;
    const items = [...(places ? matchPlaces(input.value).map(mine) : []), ...hits.slice(0, max).map(option)];
    if (!hits.length && !places) items.push(el('li', '', el('p', 'muted', stops.length ? tr`No hay paradas con ese texto.` : tr`El listado de paradas se está cargando.`)));
    if (hits.length > 20 && !places) items.push(el('li', '', el('p', 'muted', tr`Se muestran 20 de ${hits.length}. Escribe algo más para afinar.`)));
    if (places) {
      if (places === 'home' && hits.length > max && !all) items.push(el('li', '', btn(tr`Ver más paradas (${hits.length - max})`, () => show(true), 'more')));
      if (enough || !items.length) items.push(el('li', 'wait', el('p', 'muted', enough ? tr`Buscando calles y lugares…` : tr`Sigue escribiendo.`)));
      search(input.value);
    }
    out.replaceChildren(...items);
    out.hidden = false;
  };
  input.addEventListener('input', () => { onEdit(); show(); });
  input.addEventListener('focus', () => { input.select(); offer(); });
  const field = input.closest('.field');
  // Al cerrarse la lista lo de debajo sube: se espera a que acabe el toque, para que no caiga en otro botón.
  let touching = false;
  document.addEventListener('pointerdown', () => { touching = true; }, true);
  document.addEventListener('keydown', () => { touching = false; }, true);
  document.addEventListener('pointerup', (e) => { if (!field.contains(e.target)) setTimeout(() => { out.hidden = true; }, 100); });
  field.addEventListener('focusout', (e) => { if (!touching && e.relatedTarget && !field.contains(e.relatedTarget)) out.hidden = true; });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') out.querySelector('button:not(.placeChip)')?.click();
    if (e.key === 'Escape') out.hidden = true;
  });
}
finder($('#q'), (s) => {
  $('#q').value = '';
  if (s.kind === 'place') setup({ at: s }); else location.hash = `#/parada/${s.kind}/${s.id}`;
}, () => { $('#qStatus').textContent = ''; }, 'home');
$('#qHere').onclick = aroundMe;

/* Origen y destino */
for (const end of ['from', 'to']) {
  finder($(`#${end}`),
    (s) => { trip[end] = s; if (trip.from && trip.to) { editing = false; enterTrip(); } saveTrip(); renderTrip(); },
    () => { delete trip[end]; planRun++; $('#plans').replaceChildren(); $('#tripStatus').textContent = ''; },
    true);
  const out = $(`#${end}`).closest('.field').querySelector('.results');
  addVoice($(`#${end}`), (text) => { out.replaceChildren(el('li', '', el('p', 'muted', text))); out.hidden = !text; });
}
paintMode();
$('#usualSet').onclick = () => {
  const others = usuals.filter((u) => !sameTrip(u, trip));
  usuals = others.length < usuals.length ? others : [...usuals, { from: trip.from, to: trip.to }];
  ranked = null;
  $('#usualUndo').hidden = true;
  store(USUALS_KEY, usuals);
  usualToggle();
  renderUsual();
};
/* Otra hora de salida o de llegada. No se guarda: al volver a abrir la app se busca para ahora. */
$('#when').onchange = (e) => {
  const at = $('#whenAt');
  at.hidden = e.target.value === 'now';
  const { date, minute } = valenciaNow();
  at.min = `${date}T00:00`;
  if (!at.hidden && !at.value) {
    const next = Math.ceil((minute + 30) / 15) * 15;
    at.value = `${addDays(date, next >= 1440 ? 1 : 0)}T${hhmm(next)}`;
  }
  $('#plans').replaceChildren();
  calculate();
};
$('#whenAt').onchange = () => { $('#plans').replaceChildren(); calculate(); };
/** Lo elegido: null si es ahora, o { arrive, date, minute }. */
function chosenTime() {
  const kind = $('#when').value;
  const m = /^(\d{4}-\d\d-\d\d)T(\d\d):(\d\d)/.exec($('#whenAt').value);
  return kind === 'now' || !m ? null : { arrive: kind === 'arrive', date: m[1], minute: m[2] * 60 + +m[3] };
}
/** Viajes para otro día u otra hora, solo con el horario previsto. */
async function planLater(from, to, { arrive, date, minute }, mode) {
  const nets = netsOf(mode);
  const via = viaOf(from, to);
  let base = { date, minute };
  let by = null;
  if (arrive) {
    // De madrugada se cuenta desde el día anterior, para poder salir antes de medianoche.
    const early = minute < 240;
    by = minute + (early ? 1440 : 0);
    base = { date: addDays(date, early ? -1 : 0), minute: Math.max(0, by - 240) };
    const today = valenciaNow();
    if (base.date === today.date) base.minute = Math.max(base.minute, today.minute);
  }
  const leave = (p) => p.legs.find((l) => l.mode !== 'walk').dep - (p.legs[0].mode === 'walk' ? p.legs[0].min : 0);
  const search = async (minute) => (await planCombined(from, to, stops, nets, { now: { date: base.date, minute }, live: false, arriveBy: by, wanted: 16, later: 60, via })).map((p) => ({ ...p, base: minute }));
  let plans = await search(base.minute);
  if (!arrive && plans.length < 5) {
    // Con pocos viajes (de madrugada, pueblos) se mira también unas horas más tarde.
    const more = (await search(base.minute + 360)).map((p) => ({ ...p, base: base.minute, arrive: p.arrive + 360, legs: p.legs.map((l) => (l.dep == null ? l : { ...l, dep: l.dep + 360 })) }));
    plans = prune([...plans, ...more], via);
  }
  if (!arrive) return preferredFirst(plans.sort((a, b) => leave(a) - leave(b) || a.arrive - b.arrive), via, 10);
  // Primero las que llegan a tiempo, de la que sale más tarde a la que sale antes; después, la siguiente que llega tarde y otras hasta media hora después.
  const over = plans.filter((p) => base.minute + p.arrive > by).map((p) => ({ ...p, over: true }));
  return [...preferredFirst(plans.filter((p) => base.minute + p.arrive <= by).sort((a, b) => leave(b) - leave(a) || a.arrive - b.arrive), via, 7), ...over.sort((a, b) => a.arrive - b.arrive).filter((p, i) => !i || base.minute + p.arrive <= by + 30).slice(0, 3)];
}
$('#swap').onclick = () => { [trip.from, trip.to] = [trip.to, trip.from]; saveTrip(); renderTrip(); };

/** Enlaces del conector: #/ir/<origen>/<destino>/<medio>. Un extremo es metro:57, bus:177 o p:latitud:longitud:nombre. */
function readEnd(part) {
  let text;
  try { text = decodeURIComponent(part); } catch { return undefined; }
  const [kind, a, b, ...name] = text.split(':');
  if (kind !== 'p') return stops.find((s) => s.kind === kind && s.id === a);
  const [lat, lon] = [Number(a), Number(b)];
  return Number.isFinite(lat) && Number.isFinite(lon) ? { kind: 'place', id: `${lat},${lon}`, name: name.join(':') || tr`Punto elegido`, lat, lon } : undefined;
}
function openTrip(from, to, mode) {
  Object.assign(trip, { from: readEnd(from), to: readEnd(to) });
  if (['both', 'metro', 'bus', ...(trainsOn() ? ['rail'] : [])].includes(mode)) setMode(mode);
  saveTrip();
  history.replaceState(null, '', '#/ir'); // al recargar no se pisa lo que se cambie después
}

const stationName = (id) => find('metro', id)?.name ?? tr`estación ${id}`;
/** Parada donde empieza ('from') o acaba ('to') un trayecto. La EMT no siempre da su número: entonces, por el nombre. */
function rideEnd(l, side) {
  if (!l || l.mode === 'walk') return null;
  const id = l[`${side}Id`] ?? l[side] ?? (side === 'from' ? l.stopId : null);
  const name = norm(l[`${side}Name`]);
  return stops.find((s) => s.kind === l.mode && s.id === String(id)) ?? (name ? stops.find((s) => s.kind === l.mode && norm(s.name) === name) : null);
}
/** Para poner en negrita parte de un texto traducido: `mark` la señala y `bold` hace los trozos. */
const bold = (text) => text.split(/[\u0001\u0002]/).map((s, i) => (i % 2 ? el('strong', '', s) : s));
const mark = (s) => `\u0001${s}\u0002`;
function step(l, target0, i, legs, origin, access) {
  if (l.mode === 'walk') {
    const target = l.toName && l.toName !== target0?.name ? l.toName : l.to ? stationName(l.to) : nameOf(target0);
    const where = /transit link|street/i.test(target) ? tr`la parada` : target;
    const [a, z] = [i ? rideEnd(legs[i - 1], 'to') : origin, i < legs.length - 1 ? rideEnd(legs[i + 1], 'from') : target0];
    // Solo al salir a la calle; con «Accesible» manda el ascensor.
    const [before, after] = [i > 0 && legs[i - 1].mode === 'metro', legs[i + 1]?.mode === 'metro'];
    const door = !access && before !== after; // de la calle al metro o al revés
    const [station, place] = after ? [z, a] : [a, z];
    const exit = door ? exitFor(station?.id, place) : null;
    const unnamed = door && !exit ? exitsToShow(station?.id, place) : null;
    const at = exit ?? unnamed?.[0];
    const [start, goal] = at ? after ? [a, { ...z, lat: at.lat, lon: at.lon }] : [{ ...a, lat: at.lat, lon: at.lon }, z] : [a, z];
    const [one, other] = exit?.names ?? [];
    const text = tr`Anda ${l.min} min hasta ${where}`;
    const maps = a && z ? walkLink(start, goal, where, access) : null;
    if (unnamed) return el('li', '', text, el('div', 'walkLinks', maps, btn(after ? tr`Por dónde entrar` : tr`Por dónde salir`, () => openExits({ el, btn }, station, place, after ? nameOf(place) : where, unnamed, after), 'exitBtn')));
    const line = exit ? el('div', 'toward', ...bold(doorText(after, mark(one), other && mark(other)))) : null;
    return el('li', '', ...(after ? [text, ' ', maps, line] : [line, text, ' ', maps])); // en el orden en que se hace
  }
  const from = l.fromName || stationName(l.from);
  const to = l.toName || stationName(l.to);
  const when = l.dep == null ? tr`Hora sin confirmar` : l.time;
  return el('li', '',
    el('div', '', badge(l.mode, l.line), ` ${from} → ${to}`),
    l.dest ? el('div', 'toward', ...bold(tr`Destino ${mark(l.dest)}`)) : null, // lo que hay que buscar en el letrero
    l.mode === 'tren' && byRoad(l.line) ? el('div', 'toward', tr`En autobús, en lugar del tren`) : null,
    l.guess ? el('div', 'muted', tr`Horario de ${l.guess}, sin confirmar`) : null,
    el('div', 'muted', `${when}${l.live ? ` (${driftText(l.late, l.mode) || tr`en directo`})` : ''} · ${l.min} min${l.stops ? `, ${l.stops} ${l.stops === 1 ? tr`parada` : tr`paradas`}` : ''}${l.stopId ? tr` · parada ${l.stopId}` : ''}${l.platform ? ` · ${tr`vía ${l.platform}`}` : ''}`));
}
function onFootMark(min) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = '<circle cx="13" cy="4" r="2"/><path d="M7 21l3-6 1-6 4 4 3 1M10 15l4 3 1 3M11 9l-4 2-1 3"/>';
  const mark = el('span', 'foot-min', icon, `${min} min`);
  mark.title = tr`${min} min andando`;
  return mark;
}
let zones = null; // zona tarifaria de cada estación
const zonesReady = loadZones().then((z) => { zones = z; }, () => {});
const ZONE_TEXT = {
  A: tr`Todo el recorrido se puede hacer dentro de la zona A.`,
  B: tr`Todo el recorrido se puede hacer dentro de la zona B.`,
  'A o B': tr`Todas las estaciones están en las zonas A y B a la vez, así que vale cualquiera de las dos.`,
  AB: tr`El recorrido pasa por las zonas A y B. Cuenta por dónde pasa, no solo dónde empieza y acaba.`,
  'B+': tr`El + es el suplemento del aeropuerto. El resto del recorrido no necesita la zona A.`,
  'AB+': tr`El recorrido pasa por la zona A y llega o sale del aeropuerto, que lleva el suplemento +.`,
};
const zoneName = (zone) => (zone === 'A o B' ? tr`A o B` : zone);
function openZone(zone, rides) {
  const metro = rides.some((l) => l.mode === 'metro');
  const bus = rides.some((l) => l.mode === 'bus');
  const changes = rides.filter((l, i) => i && (l.mode === 'bus' || rides[i - 1].mode === 'bus')).length; // entre metro y tranvía no cuentan
  const dialog = el('dialog', 'days run');
  dialog.setAttribute('aria-label', tr`Zona ${zoneName(zone)}`);
  dialog.append(...[el('h2', '', tr`Zona ${zoneName(zone)}`), el('p', '', metro ? ZONE_TEXT[zone] : tr`Toda la EMT está en la zona A.`),
    metro && bus ? el('p', '', `${tr`Combina metro y bus: el sencillo de metro y la TuiN no sirven en el bus.`} ${changes > 1 ? tr`Con SUMA solo es gratis un transbordo; los demás pueden gastar otro viaje.` : tr`Con SUMA vale el mismo viaje si cambias antes de 90 minutos.`}`) : null,
    metro && !bus ? el('p', 'muted', tr`Con TuiN no hay que elegir zona: vale para todo el metro y el tranvía.`) : null,
    metro ? btn(tr`Ver las zonas en el plano`, () => { dialog.close(); location.hash = '#/plano/zonas'; }) : null, btn(tr`Qué billete necesitas`, () => { dialog.close(); location.hash = `#/tarjetas/${zone === 'A o B' ? 'A' : zone}`; }), btn(tr`Cerrar`, () => dialog.close())].filter(Boolean));
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
/** Billete de un viaje con algún tren. La zona no se dice: no consta en los datos de Renfe. */
function openTrainTicket(mixed) {
  const dialog = el('dialog', 'days run');
  dialog.setAttribute('aria-label', tr`Billete para Cercanías`);
  dialog.append(el('h2', '', tr`Billete para Cercanías`), el('p', '', mixed ? tr`Con SUMA vale el mismo billete para todo el viaje. El sencillo de Metrovalencia y la TuiN no sirven en el tren.` : tr`Vale SUMA o un billete de Renfe. El sencillo de Metrovalencia y la TuiN no sirven.`),
    ...(mixed ? [el('p', '', tr`Con SUMA 10 es gratis un transbordo entre metro, bus y tren, antes de 90 minutos si viajas por una zona o de 110 si son más.`)] : []),
    el('p', '', tr`Valida al entrar y también al salir.`),
    el('p', 'muted', tr`No sabemos en qué zona está cada estación de tren: míralo en la máquina al comprar.`), btn(tr`Qué billete necesitas`, () => { dialog.close(); location.hash = '#/tarjetas'; }), btn(tr`Cerrar`, () => dialog.close()));
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
/** Billete de un viaje con MetroBus. La zona tampoco se dice: no consta en sus datos. */
function openBusTicket() {
  const dialog = el('dialog', 'days run');
  dialog.setAttribute('aria-label', tr`Billete para MetroBus`);
  dialog.append(el('h2', '', tr`Billete para MetroBus`), el('p', '', tr`Con SUMA vale el mismo billete en MetroBus, metro, EMT y Cercanías. La TuiN y el sencillo de Metrovalencia no sirven en estos autobuses.`),
    el('p', 'muted', tr`No sabemos en qué zona está cada parada de MetroBus: compruébalo al comprar.`), btn(tr`Qué billete necesitas`, () => { dialog.close(); location.hash = '#/tarjetas'; }), btn(tr`Cerrar`, () => dialog.close()));
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
function changesText(p) {
  const changes = changesAt(p, (l, side) => l[`${side}Name`] || stationName(l[side]));
  if (!changes.length) return el('span', 'muted', tr`Sin transbordo`);
  // La estación, en negrita. La plantilla recibe los nombres para que cada idioma ponga bien lo de delante.
  const names = new Intl.ListFormat(locale).format(changes);
  const text = tr`Transbordo en ${names}`;
  const at = text.lastIndexOf(names);
  return el('span', 'muted', text.slice(0, at), ...new Intl.ListFormat(locale).formatToParts(changes).map((x) => (x.type === 'element' ? el('strong', '', x.value) : x.value)), text.slice(at + names.length));
}
/** El viaje en corto, en el orden en que se hace: cada línea con el destino que lleva en el letrero y, entre medias, dónde se cambia. */
function waySteps(p) {
  const rides = p.legs.filter((l) => l.mode !== 'walk');
  const name = (l, side) => l[`${side}Name`] || stationName(l[side]);
  return rides.flatMap((l, i) => {
    const steps = [el('li', '', badge(l.mode, l.line), el('span', '', l.dest ? tr`Destino ${l.dest}` : tr`Hasta ${name(l, 'to')}`))];
    if (i) {
      const [off, on] = [name(rides[i - 1], 'to'), name(l, 'from')];
      steps.unshift(el('li', 'muted', el('span', '', ...bold(off === on ? tr`Transbordo en ${mark(off)}` : tr`Transbordo en ${mark(off)}, a pie hasta ${mark(on)}`))));
    }
    return steps;
  });
}
/** Billete que hace falta, en corto; vacío si no se sabe. En el bus no valen los de Metrovalencia, y SUMA sirve para todo. */
function ticketText(p) {
  const uses = (mode) => p.legs.some((l) => l.mode === mode);
  if (uses('amb')) return p.legs.every((l) => ['amb', 'walk'].includes(l.mode)) ? tr`Billete SUMA o de MetroBus` : tr`Billete SUMA`;
  if (uses('tren')) return uses('metro') || uses('bus') ? tr`Billete SUMA` : tr`Billete SUMA o de Renfe`;
  const zone = zones && zoneOf(p, zones);
  if (!zone) return '';
  if (!uses('metro')) return tr`Billete EMT o SUMA`;
  return uses('bus') ? tr`Billete SUMA de zona ${zoneName(zone)}` : tr`Billete de zona ${zoneName(zone)}`;
}
function planCard(p, target = trip.to, origin = trip.from, at = undefined) {
  const rides = p.legs.filter((l) => l.mode !== 'walk');
  const first = rides[0];
  const chain = el('div', 'chain');
  rides.forEach((l, i) => chain.append(...(i ? ['→'] : []), badge(l.mode, l.line)));
  chain.append(changesText(p));
  const walk = p.legs[0].mode === 'walk' ? p.legs[0].min : 0;
  const later = p.base != null; // para otra hora: se dice cuándo, no cuánto falta
  const last = p.legs.at(-1);
  if (walk) chain.prepend(onFootMark(walk), '→');
  if (last.mode === 'walk') chain.lastChild.before('→', onFootMark(last.min));
  const zone = zones && zoneOf(p, zones);
  if (zone) chain.append(btn(tr`Zona ${zoneName(zone)}`, () => openZone(zone, rides), 'zone', tr`Billete de zona ${zoneName(zone)}: ver por qué`));
  if (rides.some((l) => l.mode === 'amb')) chain.append(btn('SUMA', openBusTicket, 'zone', tr`Billete para MetroBus`));
  else if (rides.some((l) => l.mode === 'tren')) { const mixed = rides.some((l) => l.mode !== 'tren'); chain.append(btn(mixed ? 'SUMA' : tr`Billete`, () => openTrainTicket(mixed), 'zone', tr`Billete para Cercanías`)); }
  const warnings = el('div', 'notices');
  planNotices(warnings, p, at, later);
  return el('article', 'card',
    el('div', 'top', el('h2', 'leaves', ...leaving(p)), el('div', 'when', later ? tr`Llegas ${hhmm(p.base + p.arrive)}` : p.confirmed ? tr`Llegas ~${clock(p.arrive)}` : tr`~${p.arrive} min o más`)),
    chain, warnings, el('ol', 'steps', ...p.legs.map((l, i) => step(l, target, i, p.legs, origin, p.access))),
    !later && p.confirmed && rides.every((l) => l.time) ? btn(tr`Iniciar trayecto`, (e) => startTrip(e.target, p, origin, target), 'go') : null);
}
async function startTrip(b, p, from, to) {
  b.disabled = true;
  try {
    const rides = await Promise.all(p.legs.filter((l) => l.mode !== 'walk').map((l) => rideStops(l, stops)));
    const uses = (m) => p.legs.some((l) => l.mode === m);
    const mode = (uses('bus') || uses('amb')) && trip.mode !== 'bus' ? 'both' : uses('tren') && trip.mode !== 'both' ? 'rail' : trip.mode;
    follow.start(buildNodes(p, from, to, rides), to.name, p.access, { goal: { kind: to.kind, id: to.id, name: to.name, lat: to.lat, lon: to.lon }, mode, via: viaOf(from, to) });
  } catch { b.textContent = tr`No se ha podido iniciar. Reintentar`; }
  b.disabled = false;
}
let detail = false; // se ve un trayecto concreto, en su propia pantalla
let editing = false; // cambiando el origen o el destino sin salir de ella
/** El menú de abajo solo está en las pantallas principales: el detalle de un trayecto o de una parada se cierra con su X. */
const frame = () => document.body.classList.toggle('sub', view === 'stop' || (view === 'trip' && detail));
function renderTrip() {
  const before = detail;
  const both = trip.from && trip.to;
  if (both && key(trip.from) === key(trip.to)) editing = true;
  detail = !!both || (detail && editing);
  $('#trip').classList.toggle('detail', detail);
  $('#trip').classList.toggle('editing', editing);
  $('#tripHead').hidden = !detail;
  $('#tripName').textContent = editing || !both ? tr`Cambiar trayecto` : tr`A ${nameOf(trip.to)}`;
  $('#tripFrom').textContent = editing || !both ? '' : tr`Desde ${nameOf(trip.from)}`;
  frame();
  if (detail && !before) scrollTo(0, 0);
  for (const end of ['from', 'to']) $(`#${end}`).value = trip[end] ? nameOf(trip[end]) : '';
  $('#plans').replaceChildren();
  return calculate();
}
/** Viajes para salir ahora: { plans, failed: redes que no han respondido }. */
/** Una red que tarda no hace esperar a las demás: `onPart` recibe lo que ya hay cada vez que responde una. */
async function findPlans(from, to, mode, onPart) {
  const hasPlace = [from, to].every((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
  const place = (plan) => (hasPlace ? plan() : Promise.reject(new Error('Sin coordenadas')));
  const got = [[], [], []];
  const via = viaOf(from, to);
  const join = () => preferredFirst(prune([...got[0], ...got[1], ...got[2].filter((p) => !['metro', 'bus'].includes(p.kind))], via), via, via ? 7 : 5); // con transbordo preferido caben también las horas de la tarjeta
  const [metro, bus, mixed] = await Promise.allSettled([
    mode === 'bus' ? [] : place(() => planCombined(from, to, stops, ['metro'], { live: !offline(), via })).catch((e) => { if (offline()) throw e; return []; }).then((p) => (p.length || offline() ? p : planMetro(from, to, stops))),
    // Si el planificador de la EMT no responde o no encuentra nada, se calcula con su horario. También si la persona ha cambiado su paso al andar: la EMT usa el suyo.
    ['metro', 'rail'].includes(mode) ? [] : place(() => (offline() || changed(['pace']) ? Promise.resolve([]) : planBus(from, to)).catch(() => []).then((p) => (p.length ? p : planCombined(from, to, stops, ['bus'])))),
    mode === 'both' || mode === 'rail' || (mode === 'bus' && metrobusOn()) ? place(() => planCombined(from, to, stops, netsOf(mode), { live: !offline(), via })) : [],
  ].map(async (p, i) => { got[i] = await p; if (got[i].length) onPart?.(join()); }));
  const failed = [metro.status === 'rejected' && 'metro', bus.status === 'rejected' && 'bus', mixed.status === 'rejected' && (mode === 'rail' ? tr`metro con tren` : mode === 'bus' ? 'MetroBus' : trainsOn() ? tr`metro, bus y tren` : tr`metro con bus`)].filter(Boolean);
  return { plans: join(), failed };
}
/** Para los favoritos: lo que haya a los 4 segundos o, si aún no hay nada, lo primero que llegue. */
function soonPlans(from, to, mode) {
  return new Promise((ok, no) => {
    let part = null;
    let late = false;
    setTimeout(() => { late = true; if (part) ok(part); }, 4000);
    findPlans(from, to, mode, (plans) => { if (plans.some((p) => p.confirmed)) { part = plans; if (late) ok(part); } }).then((r) => ok(r.plans), no);
  }).then(onlyOpen);
}
/** Con «Accesible», los viajes que Renfe no da por no accesibles; sin ella, o si no se ha podido mirar, todos. */
async function onlyOpen(plans) {
  const got = trip.access && plans.length ? await checkTrips(plans).catch(() => null) : null;
  return got ? plans.filter((p) => !got.notes.get(p).blocked) : plans;
}
/** Lo que se sabe de la accesibilidad de un viaje. */
function accessNote({ nets, broken, ramp, closed, no, unsure, lifts, train }) {
  const names = (ids) => ids.map((id) => find('metro', id)?.name ?? id).join(', ');
  const box = el('div', 'tripAccess');
  const alert = (text) => { const n = el('div', 'notice'); n.innerHTML = WARN; n.append(el('span', '', text)); box.append(n); };
  const say = (text) => box.append(el('div', 'muted', text));
  if (closed.length) alert(tr`Acceso no garantizado, según Renfe: ${closed.join(', ')}`);
  if (broken.length || lifts.length) alert(tr`Ascensor averiado: ${[names(broken), ...lifts].filter(Boolean).join(', ')}`);
  if (nets.has('metro')) say(ramp.length ? tr`Sin plataforma: ${names(ramp)}. Pide la rampa en el 961 924 166.` : tr`Con plataforma o andén de tranvía en todas las estaciones.`);
  if (no.length) say(tr`Según Renfe, no es accesible: ${no.join(', ')}.`);
  if (train) say(tr`Según Renfe, este tren no es accesible.`);
  if (unsure.length) say(tr`Renfe no deja claro si es accesible: ${unsure.join(', ')}.`);
  if (nets.has('tren') && !no.length && !train && !unsure.length && !closed.length) say(lifts.length ? tr`Con los ascensores en marcha, tren y estaciones accesibles, según Renfe.` : tr`Tren y estaciones accesibles, según Renfe.`);
  if (nets.has('bus')) say(tr`EMT: autobús con rampa, acceso desde la calle sin confirmar.`);
  if (nets.has('amb')) say(tr`MetroBus: rampa y acceso desde la calle sin confirmar.`);
  return box;
}
let unlocked = ''; // búsqueda en la que se ha pedido ver también los viajes no accesibles
/** Con «Accesible», cada viaje dice lo que se sabe. Los que Renfe da por no accesibles solo salen si se piden. */
async function drawPlans(plans, to, from, overTitle, at) {
  const mine = preferred(plans, viaOf(from, to));
  const heads = (p, before) => (p.over && !before?.over ? [el('h2', 'over', overTitle)] : !p.over && mine.has(before) && !mine.has(p) ? [el('h2', 'over', tr`Otras opciones`)] : []);
  const plain = (p) => planCard(p, to, from, at && { date: at, minute: p.base });
  const simple = () => $('#plans').replaceChildren(...plans.flatMap((p, i) => [...heads(p, plans[i - 1]), plain(p)]));
  if (!trip.access || !plans.length) { simple(); return ''; }
  const run = planRun;
  const got = await checkTrips(plans).catch(() => null);
  if (run !== planRun) return '';
  if (!got) { simple(); return tr`No se han podido comprobar los datos de accesibilidad.`; }
  const note = (p) => got.notes.get(p);
  const card = (p) => {
    p.access = true; // las rutas a pie van al ascensor, también con el trayecto en marcha
    const node = plain(p);
    node.querySelector('.steps').before(accessNote(note(p)));
    return node;
  };
  const open = got.plans.filter((p) => !note(p).blocked);
  const shut = got.plans.filter((p) => note(p).blocked);
  const title = (p, before) => (!p.over && note(p).partial && !(before && note(before).partial) ? [el('h2', 'over', tr`Con datos incompletos`)] : heads(p, before));
  const nodes = open.flatMap((p, i) => [...title(p, open[i - 1]), card(p)]);
  if (shut.length) {
    const id = [key(from), key(to), trip.mode].join();
    const every = (field) => [...new Set(shut.flatMap((p) => note(p)[field]))].join(', ');
    const box = el('div', 'blocked');
    const draw = () => box.replaceChildren(
      el('p', 'muted', [
        unlocked === id ? '' : shut.length > 1 ? tr`${shut.length} viajes ocultos.` : tr`1 viaje oculto.`,
        every('closed') && tr`Renfe avisa de que ahora no garantiza el acceso para personas con movilidad reducida en ${every('closed')}.`,
        every('no') && tr`Según Renfe, no es accesible: ${every('no')}.`,
        shut.some((p) => note(p).train) && tr`Según Renfe, hay trenes que no son accesibles.`,
      ].filter(Boolean).join(' ')),
      btn(unlocked === id ? tr`Ocultar esos viajes` : tr`Ver de todos modos`, () => { unlocked = unlocked === id ? '' : id; draw(); }),
      ...(unlocked === id ? shut.map(card) : []));
    draw();
    nodes.push(box);
  }
  $('#plans').replaceChildren(...nodes);
  return got.known ? '' : tr`No se ha podido comprobar si hay ascensores averiados.`;
}
async function calculate() {
  const { access } = trip;
  usualToggle();
  renderDays(chosenTime()?.date);
  const run = ++planRun;
  const status = $('#tripStatus');
  if (!trip.from || !trip.to) { status.textContent = trip.from || trip.to || !usuals.length ? tr`Elige origen y destino de la lista.` : ''; return; }
  if (key(trip.from) === key(trip.to)) { status.textContent = tr`El origen y el destino son la misma parada.`; return; }
  if (!stops.length) { status.textContent = tr`Cargando paradas…`; return; }
  const [from, to] = [trip.from, trip.to].map((s) => find(s.kind, s.id) ?? s);
  if (!$('#plans').children.length) status.textContent = tr`Calculando…`;
  const hasPlace = [from, to].every((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon));
  const { mode } = trip;
  const other = chosenTime();
  if (other) {
    const at = hhmm(other.minute);
    const day = other.date !== valenciaNow().date && dayName(other.date, { weekday: 'long', day: 'numeric', month: 'long' });
    const what = other.arrive ? (day ? tr`Llegando antes de las ${at} del ${day}` : tr`Llegando antes de las ${at} de hoy`)
      : day ? tr`Saliendo desde las ${at} del ${day}` : tr`Saliendo desde las ${at} de hoy`;
    let found = [];
    let noTrains = '';
    const now = valenciaNow();
    let problem = other.date < now.date || (other.date === now.date && other.minute < now.minute) ? tr`Esa hora ya ha pasado.` : '';
    if (!problem) try { found = hasPlace ? await planLater(from, to, other, mode) : []; if (netsOf(mode).includes('tren') && !(await availableDays('tren').catch(() => [other.date])).includes(other.date)) noTrains = tr`Renfe aún no ha publicado el horario de ese día: faltan los trenes.`; } catch (e) { problem = e.message === 'Día sin horario' ? tr`Todavía no hay horario publicado para ese día.` : tr`No se han podido calcular los viajes.`; }
    if (run !== planRun) return;
    const about = await drawPlans(found, to, from, tr`Llegan después de las ${at}`, other.arrive && other.minute < 240 ? addDays(other.date, -1) : other.date);
    if (run !== planRun) return;
    status.textContent = [problem || (found.length ? tr`${what}, según el horario previsto.` : tr`${what} no se han encontrado viajes.`), !problem && mode !== 'bus' && nightNote(other.date, other.minute), noTrains, about].filter(Boolean).join(' ');
    return;
  }
  await exitsReady;
  if (run !== planRun) return;
  const fresh = !$('#plans').children.length; // al refrescar se deja lo de antes hasta tenerlo todo
  const { plans, failed } = await findPlans(from, to, mode, (part) => {
    if (run !== planRun || !fresh || access) return;
    const via = viaOf(from, to);
    if (via && !preferred(part, via).size) return; // el preferido va primero: hasta tenerlo no se enseña otro
    $('#plans').replaceChildren(...part.map((p) => planCard(p, to, from)));
    status.textContent = tr`Buscando más opciones…`;
  });
  if (run !== planRun) return;
  const about = await drawPlans(plans, to, from);
  if (run !== planRun) return;
  const onFoot = hasPlace ? walkMinutes(metres(from, to)) : Infinity;
  status.textContent = [
    plans.length ? (offline() ? tr`Sin conexión, horario previsto.` : tr`Actualizado a las ${clock(0)}.`) : failed.length ? '' : noTrips(mode),
    mode !== 'bus' && nightNote(valenciaNow().date, valenciaNow().minute),
    onFoot <= 30 ? tr`Andando son unos ${onFoot} min.` : '',
    about,
    failed.length ? tr`No se han podido consultar las combinaciones de ${failed.join(tr` ni de `)}.` : '',
  ].filter(Boolean).join(' ');
}

/* Cerca de mí */
const near = createNear({ $, el, btn, finder, describe, planCard, walkMark: onFootMark, clock, inMinutes, getStops: () => stops });

/* Un lugar guardado que cambia de nombre o de dirección cambia también en los trayectos que lo usan */
const replace = (old, now) => {
  const swap = (s) => (s && !s.here && key(s) === key(old) ? now : s);
  usuals = usuals.map((u) => ({ ...u, from: swap(u.from), to: swap(u.to) }));
  ranked = null;
  if (usuals.length) store(USUALS_KEY, usuals);
  for (const end of ['from', 'to']) if (trip[end]) trip[end] = swap(trip[end]);
  saveTrip();
  near.moved(old, now);
  if (view === 'trip') { renderUsual(); renderTrip(); }
};
onPlaceChange(replace);

/* Un enlace puede traer un punto que no es el de la dirección que dice su nombre: manda la dirección. Lo elegido en el buscador lleva `detail` y ya es bueno. */
const checked = new Set();
async function verify(...ends) {
  for (const p of ends) {
    if (p?.kind !== 'place' || p.here || p.detail || checked.has(p.id + p.name) || !parseAddress(p.name)) continue;
    checked.add(p.id + p.name);
    const right = (await findAddress(p.name).catch(() => null))?.place;
    if (right) replace(p, { ...right, name: p.name }); else checked.delete(p.id + p.name); // sin red se intenta otra vez
  }
}

/* Trayecto en marcha */
/** Cómo seguir desde una parada a mitad de viaje, con el mismo medio y el mismo transbordo preferido. */
async function onward({ from, to, mode, access, via, ...here }) {
  if (mode === 'access') mode = 'metro'; // trayecto empezado con una versión anterior
  const [at, goal] = [from, to].map((s) => find(s.kind, s.id) ?? s);
  if (!stops.length || !Number.isFinite(at.lat)) throw new Error('Sin paradas');
  const nets = netsOf(mode);
  const hub = via === at.id ? null : via;
  let plans = preferredFirst(await planCombined(at, goal, stops, nets, { here, via: hub }), hub, 3);
  const got = access ? await checkTrips(plans).catch(() => null) : null;
  if (got) plans = got.plans.filter((p) => !got.notes.get(p).blocked);
  const onFoot = access ? Infinity : walkMinutes(metres(at, goal));
  return {
    list: plans.map((plan) => {
      const rides = plan.legs.filter((l) => l.mode !== 'walk');
      const [main, under] = leaving(plan);
      const late = driftText(rides[0].late, rides[0].mode);
      return {
        plan, main, under: [under?.textContent, late].filter(Boolean).join(' · '), arrive: clock(plan.arrive), key: rides.map((l) => `${l.line}${l.time}`).join(),
        chain: () => el('span', 'chain', ...rides.map((l) => badge(l.mode, l.line))),
        steps: () => [el('ol', 'way', plan.legs[0].mode === 'walk' ? el('li', 'muted', tr`Anda ${plan.legs[0].min} min hasta ${plan.legs[0].toName}`) : null, ...waySteps(plan)), got ? accessNote(got.notes.get(plan)) : null],
      };
    }),
    note: [onFoot <= 30 ? tr`Andando son unos ${onFoot} min.` : '', access && !got?.known ? got ? tr`No se ha podido comprobar si hay ascensores averiados.` : tr`No se han podido comprobar los datos de accesibilidad.` : '', offline() ? tr`Sin conexión, horario previsto.` : ''].filter(Boolean).join(' '),
  };
}
const nodesOf = async (p, { key: k, name, lat, lon }, to) => {
  const [kind, id] = k.split(':');
  const rides = await Promise.all(p.legs.filter((l) => l.mode !== 'walk').map((l) => rideStops(l, stops)));
  return buildNodes(p, { kind, id, name, lat, lon }, to, rides);
};
const follow = createFollow({ $, el, btn, badge, onChange: () => ongoing(), onward, nodesOf });
function ongoing() {
  const on = follow.active();
  $('#ongoing').hidden = !on || view === 'follow';
  if (on) $('#ongoing').textContent = tr`Trayecto en marcha hacia ${on.to}`;
}

/* Plano del metro */
const plan = createPlan({ box: $('#plan'), el, btn, badge, open: (id) => { location.hash = `#/parada/metro/${id}`; }, guide: () => { location.hash = '#/tren'; } });
const cards = createCards({ box: $('#cards'), el, btn });
const guide = createGuide({ box: $('#guide'), el, btn, badge, trips: () => usuals.map((u) => ({ ...u, from: find(u.from.kind, u.from.id) ?? u.from, to: find(u.to.kind, u.to.id) ?? u.to })) });

/* Navegación */
let view = 'home';
if (location.hash.startsWith('#/parada/') && !history.state) history.replaceState({ direct: true }, ''); // la app se ha abierto en una parada
onPosition(() => {
  if (view === 'trip' && !detail) renderUsual();
  const settings = document.querySelector('.prefs[open]');
  if (view === 'home' && orderNow() !== shownOrder && (settings || (!handled && scrollY < 50 && !document.querySelector('dialog[open]')))) redraw();
});
// La app se abre siempre en Trayectos; un enlace a algo concreto manda. Al recargar, `#/` es Paradas y se queda.
if (!location.hash) history.replaceState(null, '', '#/ir');
function route() {
  const [, page, kind, id, mode] = location.hash.split('/');
  if (page === 'ir' && kind && id && stops.length) openTrip(kind, id, mode);
  if (page === 'favoritas' && kind && stops.length) {
    let codes = [];
    try { codes = decodeURIComponent(kind).split(','); } catch { /* enlace mal formado */ }
    const proposed = codes.map((c) => stops.find((s) => key(s) === c)).filter(Boolean).slice(0, 30);
    history.replaceState(null, '', '#/');
    if (proposed.length) setTimeout(() => setup({ proposed }));
  }
  if (page === 'guardar' && stops.length) {
    const link = location.hash;
    history.replaceState(null, '', '#/'); // las direcciones no se quedan a la vista
    setTimeout(() => importLink(link));
  }
  view = page === 'viaje' ? 'follow' : page === 'plano' ? 'plan' : page === 'tarjetas' ? 'cards' : page === 'tren' ? 'guide' : page === 'cerca' ? 'near' : page === 'ir' ? 'trip' : page === 'parada' ? 'stop' : 'home';
  for (const v of ['home', 'stop', 'trip', 'near', 'follow', 'plan', 'cards', 'guide']) $(`#${v}`).hidden = v !== view;
  document.querySelectorAll('nav a').forEach((a) => (a.hash === ({ trip: '#/ir', follow: '#/ir', plan: '#/plano', cards: '#/ir', guide: '#/ir', near: '#/cerca' }[view] ?? '#/') ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.querySelectorAll('.results').forEach((r) => { r.hidden = true; });
  $('#planBtn').setAttribute('aria-pressed', view === 'plan');
  boards = [];
  if (view !== 'trip') detail = editing = false;
  frame();
  ongoing();
  document.body.classList.toggle('onPlan', ['plan', 'cards', 'guide'].includes(view));
  if (view === 'plan' && stops.length) plan.show(stops, kind === 'zonas');
  if (view === 'cards') cards.show(kind);
  if (view === 'guide' && stops.length) guide.show(stops); else guide.leave();
  if (view === 'follow') follow.show(kind === 'mapa'); else follow.leave();
  if (view === 'home') { renderHome(); locate(); }
  if (view === 'stop') { let code = ''; try { code = decodeURIComponent(id ?? ''); } catch { /* enlace mal formado */ } renderStop(kind, code); }
  if (view === 'near' && stops.length) {
    const place = kind && readEnd(kind);
    if (place) history.replaceState(null, '', '#/cerca');
    near.show(place);
    verify(place);
  }
  if (view === 'trip') { renderUsual(); renderTrip(); verify(trip.from, trip.to, ...usuals.flatMap((u) => [u.from, u.to])); } else { planRun++; usualRun++; }
  if (view !== 'trip' && trip.mode !== chosenMode) setMode(chosenMode);
  if (sections[view]) store(LAST_KEY, sections[view]);
  refreshBoards();
}
const refresh = () => (view === 'trip' ? Promise.all([detail ? null : renderUsual(), chosenTime() && $('#plans').children.length ? null : calculate()]) : view === 'near' ? near.refresh() : view === 'home' ? Promise.all([locate(), refreshBoards()]) : refreshBoards());

/* Versión de la app: se compara cada archivo en uso con el publicado */
const running = new Map(); // archivo: su versión (ETag) al abrir la app
const appFiles = () => [location.href.split('#')[0], ...new Set([
  ...performance.getEntriesByType('resource').map((r) => r.name).filter((n) => n.startsWith(location.origin) && /\.(js|css|woff2)(\?|$)/.test(n)),
  ...netsOf('both').map((k) => new URL(`horarios/${k}/dias.json`, location.href).href),
])];
const versionOf = async (file, cache) => {
  const r = await fetch(file, { cache, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.headers.get('etag') ?? r.text();
};
const noteVersion = new Promise((ok) => { if (document.readyState === 'complete') ok(); else addEventListener('load', ok, { once: true }); })
  .then(() => Promise.allSettled(appFiles().map(async (f) => running.set(f, await versionOf(f, 'force-cache')))));
/** ¿Hay una versión nueva? Al preguntarlo queda descargada. */
async function newVersion() {
  await noteVersion;
  const changed = await Promise.all([...running].map(async ([f, v]) => (await versionOf(f, 'no-cache')) !== v));
  return changed.includes(true);
}
/** Desde los ajustes: si hay una versión nueva, recarga la página. */
async function updateApp() {
  if (offline()) throw new Error('Sin conexión');
  const found = await newVersion();
  if (found) location.reload();
  return found;
}
/* La app se actualiza sola al abrirla o al volver a ella, solo si no se pierde nada de lo que se está haciendo. Si ahora no puede ser, se deja para otro momento. */
const UPDATED = 'actualizada'; // cuándo se recargó sola: así no se repite sin fin si algo no cuadra
const PAUSE = 10 * 60000;
let waiting = false; // hay versión nueva sin poner
let lastCheck = 0;
let used = false; // ya se ha tocado algo desde que se abrió o se volvió
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { used = true; }, true);
function nothingToLose() {
  if (used || document.hidden || follow.active() || document.querySelector('dialog[open], .listening')) return false;
  if (document.activeElement?.matches('input, select, textarea') || [...document.querySelectorAll('.results')].some((r) => !r.hidden && r.offsetParent)) return false;
  // Un viaje buscado se pierde al recargar si no queda guardado; la hora elegida y el destino de «Cerca de mí», siempre.
  if ($('#when').value !== 'now' || $('#goal').value || $('#q').value) return false;
  if ((trip.from || trip.to) && (usuals.length || trip.from?.here || trip.to?.here)) return false;
  return ['home', 'stop', 'trip'].includes(view) && scrollY < 50;
}
function updateAlone() {
  if (!waiting || !nothingToLose()) return;
  try {
    if (Date.now() - Number(sessionStorage.getItem(UPDATED)) < PAUSE) return;
    sessionStorage.setItem(UPDATED, Date.now());
  } catch { return; }
  location.reload();
}
async function checkVersion() {
  if (offline() || Date.now() - lastCheck < PAUSE) return;
  lastCheck = Date.now();
  waiting ||= await newVersion().catch(() => false);
  updateAlone();
}
noteVersion.then(checkVersion);
$('#planBtn').onclick = () => { location.hash = view === 'plan' ? load(LAST_KEY, '#/ir') : '#/plano'; };
// Al volver la señal se piden los datos en directo sin esperar.
for (const e of ['online', 'offline']) addEventListener(e, () => refresh());

/* Copia en el móvil para abrir sin cobertura (sw.js). Se guarda lo que se usa y, además, lo de las favoritas. */
async function keepCopy() {
  if (offline()) return;
  const sw = navigator.serviceWorker;
  if (!sw.controller) await new Promise((ok) => { sw.addEventListener('controllerchange', ok, { once: true }); });
  const files = [...appFiles(), 'accesos.json', 'manifest.webmanifest', 'manifest-oscuro.webmanifest', 'icon-192-v3.png', 'icon-v3.svg', 'idioma-ca.js', 'idioma-en.js'];
  const kept = new Set();
  for (const net of netsOf('both')) {
    const { days } = await (await fetch(`horarios/${net}/dias.json`)).json();
    for (const n of Object.values(days)) kept.add(new URL(`horarios/${net}/viajes-${n}.json`, location.href).href);
    const { date } = valenciaNow();
    for (const n of new Set([-1, 0, 1, 2].map((d) => days[addDays(date, d)]).filter((n) => n != null))) files.push(`horarios/${net}/viajes-${n}.json`);
    files.push(`horarios/${net}/paradas.json`);
    files.push(...favs.filter((f) => f.kind === net).map((f) => `horarios/${net}/${encodeURIComponent(f.id)}.json`));
  }
  for (const f of files) await fetch(f).catch(() => {});
  // Los viajes de días que ya no están publicados no hacen falta.
  for (const k of await caches.keys()) {
    const cache = await caches.open(k);
    for (const r of await cache.keys()) if (/\/viajes-[^/]*$/.test(r.url) && !kept.has(r.url)) await cache.delete(r);
  }
}
if ('serviceWorker' in navigator) {
  addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(() => setTimeout(() => keepCopy().catch(() => {}), 3000), () => {});
  });
}
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (document.hidden) return; used = false; refresh(); updateAlone(); checkVersion(); });
setInterval(() => { if (!document.hidden) refresh(); }, 30000);

route();
loadStops((list) => {
  stops = list;
  favs = favs.map((f) => stops.find((s) => key(s) === key(f)) ?? f);
  const typing = document.activeElement?.matches('input');
  if (!typing) route();
}).catch(() => { $('#listStatus').textContent = tr`No se ha podido cargar el listado de paradas. Recarga la página para reintentarlo.`; });
