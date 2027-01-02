import { driftText, guesses, guessOf, inMinutes, lead, departuresOfDay, stopsOf, destinationsOf, mergeLive, availableDays, nightNote, valenciaNow, dayDiff, dayName } from './timetable.js';
import { mergeTrains } from './tren.js';
import { mergeBuses } from './metrobus.js';
import { closeOutside } from './dialog.js';
import { tr } from './i18n.js';

const ROW = 58; // alto fijo de cada fila; igual que .slot en style.css
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const capital = (s) => s[0].toUpperCase() + s.slice(1);

/** Selector de día: una lista vertical con fechas exactas. */
async function pickDay(kind, current, onPick) {
  const days = await availableDays(kind);
  const today = valenciaNow().date;
  const dialog = el('dialog', 'days');
  dialog.setAttribute('aria-label', tr`Elegir día`);
  const list = el('ul');
  for (const d of days) {
    const n = dayDiff(d, today);
    const b = el('button', d === current ? 'on' : '');
    b.type = 'button';
    b.append(el('strong', '', n === 0 ? tr`Hoy` : n === 1 ? tr`Mañana` : capital(dayName(d))),
      el('span', 'muted', n < 2 ? dayName(d, { weekday: 'long', day: 'numeric', month: 'long' }) : dayName(d, { day: 'numeric', month: 'long' })));
    if (d === current) b.setAttribute('aria-current', 'date');
    b.onclick = () => { dialog.close(); onPick(d); };
    const li = el('li');
    li.append(b);
    list.append(li);
  }
  const close = el('button', '', tr`Cerrar`);
  close.type = 'button';
  close.onclick = () => dialog.close();
  dialog.append(el('h2', '', tr`Elige un día`), list, close);
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  (list.querySelector('.on') ?? list.querySelector('button'))?.focus();
}

/**
 * Horario de un día en una parada. Solo el tirador (o el teclado) lo mueve: deslizar encima mueve la página. `getLive`, si se da, trae las llegadas en directo de hoy. Solo dibuja las filas visibles.
 * `choice` guarda las líneas elegidas: { get, set }. Devuelve { day, body, status, tick } o null si no hay horario publicado.
 */
export async function timetableBoard(stop, rows, badge, getLive, choice) {
  let date = valenciaNow().date;
  let planned = await departuresOfDay(stop, date);
  if (!planned) return null;
  let deps = planned;
  let live = null; // { minute, deps } o null si no hay datos en directo
  let updating = false;
  let onScreen = false; // el directo solo se pide si la parada se ve o está a punto de verse
  let owed = true; // falta pedirlo: se hará en cuanto se vea
  let follow = true; // sigue la hora mientras no se deslice
  let only = null; // { line, dest }: solo esa línea y destino
  let saved = choice.get()?.length ? new Set(choice.get()) : null; // «línea|destino» elegidos para esta parada
  let everything = false; // verlo todo un momento sin perder lo elegido
  const every = await destinationsOf(stop);
  const total = every.length;
  const guess = await guesses(stop.kind);

  const day = el('button', 'day');
  day.type = 'button';
  const body = el('div');
  const bar = el('div', 'only');
  bar.hidden = true;
  const slider = el('div', 'slider');
  const unsure = el('p', 'muted unsure');
  body.append(bar, unsure, slider);
  const view = el('div', 'view');
  view.tabIndex = 0;
  view.setAttribute('role', 'region');
  view.setAttribute('aria-label', tr`Horario de ${stop.name}`);
  view.style.height = `${ROW * rows}px`;
  const inner = el('div', 'inner');
  view.append(inner);
  const track = el('div', 'track');
  track.setAttribute('aria-hidden', 'true'); // con teclado se mueve la propia lista
  const thumb = el('div', 'thumb');
  const bubble = el('div', 'bubble');
  bubble.hidden = true;
  thumb.append(bubble);
  track.append(thumb);
  slider.append(view, track);
  const status = el('div', 'boardStatus');
  const note = el('span', 'muted');
  const back = el('button', '', tr`Ahora`);
  back.type = 'button';
  back.setAttribute('aria-label', tr`Volver a la hora actual en ${stop.name}`);
  const pick = el('button', 'pick');
  pick.type = 'button';
  pick.setAttribute('aria-label', tr`Elegir las líneas que se ven en ${stop.name}`);
  pick.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7.500 12h9M10.500 18h3"/></svg>';
  pick.hidden = total < 2;
  pick.onclick = () => choose();
  status.append(note, back, pick);

  const nowAt = () => { const n = valenciaNow(); return n.minute - dayDiff(date, n.date) * 1440; };
  const target = () => {
    // En otro día se abre a esta misma hora, para comparar.
    const at = dayDiff(date, valenciaNow().date) === 0 ? nowAt() : valenciaNow().minute;
    const i = deps.findIndex((d) => d.at >= at);
    return i < 0 ? deps.length : i;
  };
  const maxTop = () => Math.max(0, deps.length * ROW - view.clientHeight);
  let from = 0; // principio del tramo que cubre el tirador, en píxeles de la lista
  let half = 8; // filas a cada lado
  const reach = () => Math.min(maxTop(), 2 * half * ROW);
  const clampFrom = (y) => Math.min(maxTop() - reach(), Math.max(0, y));
  /** Centra el tramo en lo que se ve: como mucho una hora antes y después, y pocas salidas, para que el dedo mueva la lista despacio. */
  function centre() {
    const at = deps[Math.min(deps.length - 1, Math.round(view.scrollTop / ROW))]?.at ?? 0;
    half = Math.min(13, Math.max(5, Math.round(deps.filter((d) => Math.abs(d.at - at) <= 60).length / 2)));
    from = clampFrom(view.scrollTop - reach() / 2);
  }
  const thumbRange = () => Math.max(1, track.clientHeight - thumb.offsetHeight);

  function whenOf(d, left = d.at - nowAt()) {
    const far = left > 720 || left < -60 || date !== valenciaNow().date;
    const [main, under] = far ? [d.time] : left < 0 ? [tr`Hace ${inMinutes(-left)}`, d.time] : lead(left, d.time);
    const when = el('div', 'when', main);
    if (under) when.append(el('small', '', under));
    return when;
  }
  function draw() {
    const top = view.scrollTop;
    const first = Math.max(0, Math.floor(top / ROW) - 4);
    const last = Math.min(deps.length, Math.ceil((top + view.clientHeight) / ROW) + 4);
    const now = nowAt();
    const next = deps.findIndex((d) => d.at >= now);
    const nodes = [];
    for (let i = first; i < last; i++) {
      const d = deps[i];
      const left = d.at - now;
      const row = el('div', `dep slot${left < 0 ? ' past' : ''}${i === next && date === valenciaNow().date ? ' next' : ''}`);
      row.style.top = `${i * ROW}px`;
      const dest = el('div', 'dest');
      dest.append(el('div', 'clamp', d.dest));
      if (d.live) {
        const late = d.cancelled ? tr`Cancelado` : driftText(d.at - (d.plannedAt ?? d.at), stop.kind);
        dest.append(el('div', `live${late ? ' late' : ''}`, [d.note || late || tr`En directo`, d.platform && !d.cancelled ? tr`vía ${d.platform}` : ''].filter(Boolean).join(' · ')));
      }
      else if (d.lost) dest.append(el('div', 'muted', tr`Sin señal: puede haber pasado ya`));
      else if (d.next && !deps[i - 1]?.next) dest.append(el('div', 'muted', tr`Primeras del ${dayName(d.date)}`));
      else if (d.date !== date && deps[i - 1]?.date !== d.date) dest.append(el('div', 'muted', tr`Madrugada del ${dayName(d.date)}`));
      const when = whenOf(d, left);
      row.append(badge(stop.kind, d.line), dest, when);
      row.dataset.i = i;
      row.classList.toggle('opens', !!only);
      nodes.push(row);
    }
    if (!deps.length) nodes.push(el('p', 'muted', !total ? tr`En esta parada solo se baja.` : wanted() ? tr`Sin salidas de estas líneas este día.` : tr`Sin servicio este día.`));
    inner.replaceChildren(...nodes);
    const seen = deps[Math.min(deps.length - 1, Math.max(0, Math.round(top / ROW)))];
    day.textContent = `${capital(dayName(date, { weekday: 'long' }))} ${dayName(date, { day: 'numeric' })} ▾`;
    day.setAttribute('aria-label', tr`${dayName(date, { weekday: 'long', day: 'numeric', month: 'long' })}. Cambiar día en ${stop.name}`);
    const plain = navigator.onLine === false ? tr`Sin conexión, horario previsto` : !getLive ? tr`Horario previsto, sin retrasos`
      : date !== valenciaNow().date ? tr`Horario previsto`
        : live?.deps.length ? tr`En directo y horario previsto` : tr`Sin datos en directo. Horario previsto`;
    const lines = [...new Set(every.map((d) => d.line))].filter((l) => guessOf(guess, l, date));
    unsure.hidden = !lines.length;
    if (lines.length) unsure.textContent = tr`Horario de ${guessOf(guess, lines[0], date)}, sin confirmar: ${lines.join(', ')}`;
    note.textContent = (stop.kind === 'metro' && nightNote(date, seen?.at ?? 720)) || plain;
    bubble.textContent = seen?.time ?? '';
    track.hidden = !maxTop();
    thumb.style.transform = `translateY(${maxTop() ? Math.min(1, Math.max(0, (top - from) / reach())) * thumbRange() : 0}px)`;
    back.hidden = follow;
  }
  /* Líneas a la vista: una sola al tocar su fila (no se guarda) o las elegidas para esta parada (se guardan). */
  const id = (d) => `${d.line}|${d.dest}`;
  const wanted = () => (only ? new Set([id(only)]) : saved && !everything ? saved : null);
  const lineDests = (line) => [...new Set(planned.filter((d) => d.line === line).map((d) => d.dest))];
  function keep(d) {
    const set = wanted();
    if (!set || set.has(id(d))) return true;
    // El directo escribe algunos destinos de otra forma: se enseña si se quieren todos los de su línea.
    const dests = d.live ? lineDests(d.line) : [];
    return dests.length > 0 && !dests.includes(d.dest) && dests.every((x) => set.has(id({ line: d.line, dest: x })));
  }
  const small = (text, fn, label) => {
    const b = el('button', '', text);
    b.type = 'button';
    if (label) b.setAttribute('aria-label', label);
    b.onclick = fn;
    return b;
  };
  function drawBar() {
    choice.look?.(saved && !everything ? [...saved] : null);
    bar.hidden = !only && !saved;
    pick.classList.toggle('on', !!saved);
    if (only) bar.replaceChildren(badge(stop.kind, only.line), el('strong', '', only.dest), small('✕', () => { only = null; refilter(); }, saved ? tr`Volver a mis líneas` : tr`Ver todas las líneas`));
    else if (saved) {
      bar.replaceChildren(el('span', '', everything ? tr`Todas las líneas` : tr`${saved.size} de ${total} destinos`),
        small(everything ? tr`Ver las mías` : tr`Ver todas`, () => { everything = !everything; refilter(); }));
    }
  }
  /** Vuelve a montar la lista sin moverse de la hora que se está viendo. */
  async function refilter(at = deps[Math.min(deps.length - 1, Math.round(view.scrollTop / ROW))]?.at ?? 0) {
    drawBar();
    planned = (await departuresOfDay(stop, date, keep)) ?? planned;
    combine();
    if (follow) { home(); return; }
    const i = deps.findIndex((x) => x.at >= at);
    view.scrollTop = Math.min(maxTop(), (i < 0 ? deps.length : i) * ROW);
    centre();
    draw();
  }
  function single(d) {
    const dests = lineDests(d.line);
    only = { line: d.line, dest: dests.length === 1 ? dests[0] : d.dest };
    refilter(d.at);
  }
  /** Paradas de una salida concreta, con la hora de llegada a cada una. */
  async function showRun(d) {
    const run = await stopsOf(stop, d, date).catch(() => null);
    const dialog = el('dialog', 'days run');
    dialog.setAttribute('aria-label', tr`Paradas de la línea ${d.line} a ${d.dest}`);
    const head = el('div', 'runHead');
    const mark = badge(stop.kind, d.line);
    head.append(mark, el('h2', '', d.dest), whenOf(d));
    const list = el('ol', 'path');
    run?.stops.forEach((s, i) => {
      const li = el('li', `${i < run.here ? 'done' : i === run.here ? 'here' : ''}${i === 0 || i === run.stops.length - 1 ? ' key' : ''}`);
      if (i === run.here) li.setAttribute('aria-current', 'step');
      const row = el('div', 'runStop');
      row.append(el('span', '', s.name), el('time', '', s.time));
      li.append(row);
      list.append(li);
    });
    const kind = d.cancelled ? tr`Este tren está cancelado.` : d.live ? `${driftText(d.at - (d.plannedAt ?? d.at), stop.kind) || tr`En directo`}.` : tr`Horario previsto.`;
    dialog.append(head, el('p', 'muted', run ? kind : tr`No se ha encontrado el recorrido de esta salida.`), list, small(tr`Cerrar`, () => dialog.close()));
    closeOutside(dialog);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
    list.style.setProperty('--ride', getComputedStyle(mark).backgroundColor);
    const here = list.querySelector('.here');
    if (here) list.scrollTop = here.offsetTop - list.offsetTop - 44; // se deja a la vista la anterior
  }
  /** Lista de líneas y destinos de la parada, para elegir cuáles se ven siempre. */
  async function choose() {
    // Los destinos con cuatro salidas sueltas van al final, para que no estorben.
    const most = Math.max(...every.map((d) => d.n));
    const few = every.filter((d) => d.n < most * 0.1);
    const all = [...every.filter((d) => !few.includes(d)), ...few];
    const dialog = el('dialog', 'days setup');
    dialog.setAttribute('aria-label', tr`Líneas de ${stop.name}`);
    const list = el('ul');
    const boxes = all.map((d) => {
      const box = el('input');
      box.type = 'checkbox';
      box.checked = !saved || saved.has(id(d));
      const label = el('label');
      label.append(box, badge(stop.kind, d.line), el('strong', '', d.dest));
      const li = el('li');
      if (d === few[0]) list.append(el('li', 'muted few', tr`Con pocas salidas`));
      li.append(label);
      list.append(li);
      return box;
    });
    const places = el('div', 'places');
    places.append(list);
    const set = (value) => boxes.forEach((b) => { b.checked = value; });
    const quick = el('div', 'actions');
    quick.append(small(tr`Marcar todas`, () => set(true)), small(tr`Quitar todas`, () => set(false)));
    const done = small(tr`Guardar`, () => {
      const on = all.filter((_, i) => boxes[i].checked).map(id);
      saved = on.length && on.length < all.length ? new Set(on) : null; // todas o ninguna: sin filtro
      choice.set(saved && [...saved]);
      only = null;
      everything = false;
      dialog.close();
      refilter();
    });
    done.className = 'main';
    const end = el('div', 'actions');
    end.append(done, small(tr`Cancelar`, () => dialog.close()));
    dialog.append(el('h2', '', tr`Líneas de ${stop.name}`), el('p', 'muted', tr`Marca las que quieres ver en esta parada.`), quick, places, end);
    closeOutside(dialog);
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  function combine() {
    const today = date === valenciaNow().date;
    deps = today && live ? stop.kind === 'tren' ? mergeTrains(planned, live.deps) : stop.kind === 'amb' ? mergeBuses(planned, live.deps, live.minute, date) : mergeLive(planned, live.deps, live.minute, date, stop.kind === 'metro') : planned;
    deps = deps.filter(keep);
    inner.style.height = `${Math.max(1, deps.length) * ROW}px`;
  }
  async function updateLive() {
    if (!getLive || updating) return;
    updating = true;
    owed = false;
    try {
      const got = await getLive();
      live = { deps: got.deps, minute: valenciaNow().minute };
    } catch { live = null; } // sin minutos antiguos: parecerían actuales
    updating = false;
    combine();
    if (follow) home(); else { from = clampFrom(from); draw(); }
  }
  const watcher = new IntersectionObserver((seen) => {
    onScreen = seen.at(-1).isIntersecting;
    if (onScreen && owed) updateLive();
  }, { rootMargin: '400px 0px' });
  /** Refresco del directo. Fuera de la pantalla se deja pendiente y, a la segunda, se quitan los minutos antiguos. */
  function refreshLive() {
    if (onScreen) return updateLive();
    if (owed && live) { live = null; combine(); if (follow) home(); else draw(); }
    owed = true;
  }
  function home() {
    follow = true;
    view.scrollTop = Math.min(target() * ROW, maxTop());
    centre();
    draw();
  }
  async function show(next) {
    const loaded = await departuresOfDay(stop, next, keep);
    if (!loaded) return;
    date = next;
    planned = loaded;
    combine();
    home();
    if (date !== valenciaNow().date) { follow = false; back.hidden = false; }
  }

  inner.addEventListener('click', (e) => {
    const row = e.target.closest('.slot');
    if (row) (only ? showRun : single)(deps[row.dataset.i]);
  });

  let queued = false;
  view.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; if (Math.abs(view.scrollTop - Math.min(target() * ROW, maxTop())) > 2) follow = false; draw(); });
  }, { passive: true });

  // El tirador recorre solo unas pocas horas; mantenerlo en un extremo sigue avanzando.
  let grab = null;
  let pointer = 0;
  let edgeSince = 0;
  let frame = 0;
  const release = () => {
    if (grab == null) return;
    grab = null;
    cancelAnimationFrame(frame);
    bubble.hidden = true;
    track.classList.remove('drag');
    view.scrollTop = Math.min(maxTop(), Math.round(view.scrollTop / ROW) * ROW);
  };
  function drag(time, elapsed) {
    const y = pointer - track.getBoundingClientRect().top - grab;
    const dir = y <= 0 ? -1 : y >= thumbRange() ? 1 : 0;
    if (!dir) edgeSince = 0;
    else {
      edgeSince ||= time;
      const held = (time - edgeSince) / 1000 - 0.3; // breve pausa: tocar el extremo no dispara el avance
      if (held > 0) from = clampFrom(from + dir * reach() * Math.min(1.2, 0.15 + held * 0.25) * elapsed);
    }
    view.scrollTop = from + Math.min(1, Math.max(0, y / thumbRange())) * reach();
  }
  thumb.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    grab = e.clientY - thumb.getBoundingClientRect().top;
    pointer = e.clientY;
    edgeSince = 0;
    thumb.setPointerCapture(e.pointerId);
    bubble.hidden = false;
    track.classList.add('drag');
    let before = performance.now();
    const step = (time) => { drag(time, Math.max(0, time - before) / 1000); before = time; frame = requestAnimationFrame(step); };
    frame = requestAnimationFrame(step);
    e.preventDefault();
  });
  thumb.addEventListener('pointermove', (e) => { pointer = e.clientY; });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) thumb.addEventListener(t, release);
  view.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && deps.length) { (only ? showRun : single)(deps[Math.min(deps.length - 1, Math.round(view.scrollTop / ROW))]); return; }
    if (e.key === 'Escape' && only) { only = null; refilter(); return; }
    const step = { ArrowUp: -1, ArrowDown: 1, PageUp: -rows, PageDown: rows, Home: -deps.length, End: deps.length }[e.key];
    if (!step) return;
    e.preventDefault();
    view.scrollTop += step * ROW;
    from = clampFrom(Math.min(view.scrollTop, Math.max(from, view.scrollTop - reach())));
  });

  back.onclick = () => { const today = valenciaNow().date; if (date === today) home(); else show(today); };
  day.onclick = () => pickDay(stop.kind, date, show);

  return {
    day, body, status,
    start: () => { drawBar(); watcher.observe(body); return show(date); },
    /** Cada refresco: actualiza los minutos y, si nadie ha deslizado, avanza al siguiente metro. */
    tick: () => {
      if (follow && date !== valenciaNow().date) show(valenciaNow().date);
      else if (follow) home(); else draw();
      return refreshLive();
    },
  };
}
