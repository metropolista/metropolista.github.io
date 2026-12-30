// Ventana para guardar lo que trae un enlace del conector (enlace.js): lugares, trayectos y paradas. Nada se guarda ni se cambia sin elegirlo aquí.
import { closeOutside } from './dialog.js';
import { MAX, openRoom, plain, savedPlaces, setPlaces } from './lugares.js';
import { metres } from './planner.js';
import { tr } from './i18n.js';

const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k != null));
  return n;
};
const button = (text, cls, fn) => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = fn;
  return b;
};
const key = (s) => `${s.kind}:${s.id}`;
const wayKey = (t) => [key(t.from), key(t.to)].sort().join();

/** `data`: lo leído del enlace, o null si no está entero. `onSave` recibe { trips, stops, places, commit, undo }: lo nuevo, cuántos lugares y cómo guardarlos y volver atrás. */
export function openImport({ data, stops, favs, getUsuals, describe, onSave }) {
  const dialog = el('dialog', 'days setup import');
  dialog.setAttribute('aria-labelledby', 'importTitle');
  const title = el('h2', '', data ? tr`Guardar en Metropolista` : tr`El enlace no está completo`);
  title.id = 'importTitle';
  title.tabIndex = -1;
  const show = () => {
    closeOutside(dialog);
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    title.focus();
  };
  if (!data) {
    dialog.append(title, el('p', '', tr`Se ha cortado o ha cambiado por el camino, y podría llevar a otra dirección. No se ha guardado nada. Pide otro enlace.`), button(tr`Cerrar`, 'main', () => dialog.close()));
    show();
    return;
  }

  const places = data.places.filter((p) => p.save).map((p) => ({ p, want: null, how: 'keep' })); // want: null hasta que se toca la casilla
  const trips = data.trips.map((t) => ({ t, want: true }));
  const favorites = data.stops.map((s) => ({ s: stops.find((x) => key(x) === key(s)), want: true })).filter((x) => x.s);
  const isFav = (s) => favs.some((f) => key(f) === key(s));

  /** Qué pasaría al guardar con lo elegido ahora mismo. */
  function result() {
    const saved = savedPlaces();
    let list = [...saved];
    const moved = [];
    let added = 0;
    const use = new Map(); // sitio del enlace: el que usarán los trayectos
    const pick = ({ save, ...p }, name = p.name) => ({ ...p, name });
    for (const x of places) {
      x.same = saved.find((s) => s.id === x.p.id || (plain(s.name) === plain(x.p.name) && metres(s, x.p) < 15));
      x.clash = x.same ? null : saved.find((s) => plain(s.name) === plain(x.p.name));
    }
    // Primero lo que se ha marcado a mano; lo demás, mientras quepa.
    const isNew = (x) => !x.same && !x.clash;
    for (const x of places) if (x.clash && x.how === 'replace') {
      const now = { ...pick(x.p, x.clash.name), tag: x.clash.tag };
      list = list.map((s) => (s === x.clash ? now : s));
      moved.push([x.clash, now]);
      use.set(x.p, now);
      added++;
    }
    for (const x of places) x.on = false;
    const add = (x, name) => {
      x.on = list.length < MAX;
      if (!x.on) return;
      const now = pick(x.p, name);
      list.push(now);
      use.set(x.p, now);
      added++;
    };
    for (const x of places) if (x.clash && x.how === 'both') {
      let n = 2;
      while (list.some((s) => plain(s.name) === plain(`${x.p.name} ${n}`))) n++;
      add(x, `${x.p.name} ${n}`);
      if (!x.on) x.how = 'keep';
    }
    for (const x of places) if (isNew(x) && x.want) add(x);
    for (const x of places) if (isNew(x) && x.want == null) add(x);
    for (const x of places) if (!use.has(x.p)) use.set(x.p, x.same ?? x.clash ?? pick(x.p));
    const end = (s) => (s.kind === 'place' ? use.get(s) ?? pick(s) : stops.find((x) => key(x) === key(s)));
    const swap = (s) => moved.find(([old]) => key(old) === key(s))?.[1] ?? s;
    const have = new Set(getUsuals().map((u) => wayKey({ from: swap(u.from), to: swap(u.to) })));
    for (const x of trips) {
      x.now = { from: end(x.t.from), to: end(x.t.to), mode: x.t.mode };
      x.bad = !x.now.from || !x.now.to || key(x.now.from) === key(x.now.to);
      x.same = !x.bad && have.has(wayKey(x.now));
      if (!x.bad && x.want) have.add(wayKey(x.now)); // la ida y la vuelta son el mismo trayecto
    }
    return {
      list, moved, added, full: list.length >= MAX,
      trips: trips.filter((x) => x.want && !x.bad && !x.same).map((x) => x.now),
      stops: favorites.filter((x) => x.want && !isFav(x.s)).map((x) => x.s),
    };
  }

  const box = el('div', 'places');
  const actions = el('div', 'actions');
  const option = (name, detail, { on, same = false, off = false, note = '' }, fn) => {
    const input = el('input');
    input.type = 'checkbox';
    input.checked = on || same;
    input.disabled = same || off;
    input.onchange = () => fn(input.checked);
    return el('li', same || off ? 'have' : '', el('label', '', input, el('span', '', el('strong', '', name), el('span', 'muted', detail), note ? el('span', 'note', note) : null)));
  };
  const clashRow = (x, full) => {
    const select = el('select');
    for (const [value, text] of [['keep', tr`Dejar la que tengo`], ['replace', tr`Cambiarla por la nueva`], ['both', tr`Guardar las dos`]]) {
      const o = el('option', '', text);
      o.value = value;
      o.disabled = value === 'both' && full && x.how !== 'both';
      select.append(o);
    }
    select.value = x.how;
    select.setAttribute('aria-label', tr`Qué hacer con ${x.p.name}`);
    select.onchange = () => { x.how = select.value; draw(); };
    const line = (what, text) => el('span', 'muted', el('b', '', what), ` ${text}`);
    return el('li', 'clash', el('strong', '', tr`Ya tienes un lugar llamado ${x.clash.name}`), line(tr`Guardada:`, x.clash.detail ?? ''), line(tr`Nueva:`, x.p.detail), select,
      x.how === 'replace' ? el('span', 'muted', tr`Tus trayectos con ${x.clash.name} usarán la dirección nueva.`) : null);
  };
  const group = (name, rows) => (rows.length ? el('section', '', el('h3', '', name), el('ul', '', ...rows)) : null);

  function draw() {
    const r = result();
    const left = places.some((x) => !x.same && !x.clash && !x.on);
    const room = r.full && (left || (savedPlaces().length >= MAX && places.some((x) => x.clash))) ? el('div', 'room', el('p', 'muted', tr`Caben ${MAX} lugares como máximo.`),
      savedPlaces().length ? button(tr`Hacer sitio`, '', () => openRoom(draw)) : null) : null;
    const modes = { metro: tr`Solo metro`, bus: tr`Solo bus`, access: tr`Metro accesible` };
    const where = (s) => (s.kind !== 'place' || r.list.includes(s) ? s.name : s.detail.startsWith(s.name) ? s.detail : `${s.name}, ${s.detail}`); // sin guardar como lugar, con su dirección
    const at = box.scrollTop;
    const active = [...box.querySelectorAll('input,select')].indexOf(document.activeElement);
    box.replaceChildren(...[
      group(tr`Lugares`, places.map((x) => (x.clash ? clashRow(x, r.full)
        : option(x.p.name, x.p.detail, { on: x.on, same: !!x.same, off: !x.on && r.full, note: x.same ? (plain(x.same.name) === plain(x.p.name) ? tr`Ya lo tienes` : tr`Ya lo tienes como ${x.same.name}`) : '' }, (on) => { x.want = on; draw(); })))),
      room,
      group(tr`Trayectos`, trips.filter((x) => x.now.from && x.now.to).map((x) => option(tr`A ${where(x.now.to)}`, [tr`Desde ${where(x.now.from)}`, modes[x.now.mode]].filter(Boolean).join(' · '),
        { on: x.want && !x.bad, same: x.same, off: x.bad, note: x.bad ? tr`El origen y el destino son el mismo sitio.` : x.same ? tr`Ya lo tienes` : '' }, (on) => { x.want = on; draw(); }))),
      group(tr`Paradas`, favorites.map((x) => option(x.s.name, describe(x.s), { on: x.want, same: isFav(x.s), note: isFav(x.s) ? tr`Ya la tienes` : '' }, (on) => { x.want = on; draw(); }))),
    ].filter(Boolean));
    box.scrollTop = at;
    box.querySelectorAll('input,select')[active]?.focus();
    const count = r.added + r.trips.length + r.stops.length;
    const save = button(tr`Guardar`, 'main', () => {
      const before = savedPlaces();
      dialog.close();
      onSave({
        trips: r.trips, stops: r.stops, places: r.added,
        commit: () => { if (r.added) setPlaces(r.list, r.moved); },
        undo: () => { if (r.added) setPlaces(before, r.moved.map(([old, now]) => [now, old])); },
      });
    });
    save.disabled = !count;
    actions.replaceChildren(save, button(tr`Cancelar`, '', () => dialog.close()));
  }
  draw();
  dialog.append(title, el('p', 'muted', tr`Se añade a lo que ya tienes, solo en este móvil.`), box, actions);
  show();
}
