// «Mis lugares»: hasta cinco sitios con nombre (casa, trabajo…) para ponerlos de un toque. Se guardan solo en el móvil.
import { closeOutside } from './dialog.js';
import { openOrder } from './order.js';
import { placeSearch, toPlace, whereAmI } from './places.js';
import { tr } from './i18n.js';
import { street } from './calles.js';

const KEY = 'lugares-v1';
export const MAX = 5;
const ICONS = {
  home: '<path d="M4 11l8-7 8 7M6 9.500V20h12V9.500M10 20v-6h4v6"/>',
  work: '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16"/>',
  other: '<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
};
const USUAL = [['home', tr`Casa`], ['work', tr`Trabajo`]];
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
export const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const icon = (tag) => {
  const i = el('i', 'placeIcon');
  i.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[tag] ?? ICONS.other}</svg>`;
  return i;
};

const valid = (p) => p && p.kind === 'place' && typeof p.id === 'string' && typeof p.name === 'string' && Number.isFinite(p.lat) && Number.isFinite(p.lon);
let saved = []; // [{ kind: 'place', id, name, detail, lat, lon, tag }]: `name` es el que le pone la persona; `detail`, la dirección
try { const list = JSON.parse(localStorage.getItem(KEY)); if (Array.isArray(list)) saved = list.filter(valid).slice(0, MAX); } catch { /* nada guardado */ }
let onMove = () => {};
const keep = (list) => { saved = list; try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* almacenamiento bloqueado */ } };

/** `fn(antes, ahora)` se llama al guardar o cambiar un lugar, para que los trayectos que lo usan lo sigan. */
export const onPlaceChange = (fn) => { onMove = fn; };
export const savedPlaces = () => saved;
/** Icono según el nombre: también en español, que es como llega de un enlace. */
const tagOf = (name) => USUAL.find(([tag, text]) => [text, { home: 'casa', work: 'trabajo' }[tag]].some((t) => plain(t) === plain(name)))?.[0];
/** Cambia la lista entera. `moved`: [[antes, ahora]] de los que cambian de dirección, para que los trayectos los sigan. */
export function setPlaces(list, moved = []) {
  keep(list.map((p) => ({ ...p, tag: p.tag ?? tagOf(p.name) })).slice(0, MAX));
  for (const [old, now] of moved) onMove(old, now);
}
export const savedAt = (id) => saved.find((p) => p.id === id);
/** Lugares cuyo nombre contiene todas las palabras escritas. */
export const matchPlaces = (text) => saved.filter((p) => plain(text).split(/\s+/).every((w) => plain(p.name).includes(w)));

/** Fila para elegir un lugar de un toque. Mientras hay menos de dos, propone guardar casa y trabajo. */
export function placeChips(onPick) {
  const chip = (tag, text, label, fn) => {
    const b = button('', 'placeChip', fn);
    if (label) b.setAttribute('aria-label', label);
    b.append(icon(tag), el('span', '', text));
    return b;
  };
  const missing = saved.length < 2 ? USUAL.filter(([tag]) => !saved.some((p) => p.tag === tag)) : [];
  return el('div', 'placeChips',
    ...saved.map((p) => chip(p.tag, p.name, '', () => onPick(p))),
    ...missing.map(([tag, name]) => chip(tag, `+ ${name}`, tr`Guardar la dirección de ${name}`, () => openPlace({ name, onSave: onPick }))));
}

function show(dialog) {
  closeOutside(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/**
 * Ventana para guardar un lugar o cambiarlo. `old`: el que se cambia. `at`: dirección ya elegida.
 * Con cinco guardados, en vez de uno nuevo se enseña la lista para hacer sitio.
 */
export function openPlace({ old = null, at = null, name = '', onSave = () => {}, onRemove = null }) {
  if (!old && saved.length >= MAX) { openRoom(); return; }
  const address = (p) => (p.here ? tr`Donde estabas al guardarlo` : [p.name, p.detail].filter(Boolean).join(', '));
  let spot = old ? { ...old } : at && { ...at, detail: address(at) }; // la dirección va en `detail`
  const dialog = el('dialog', 'days placeEdit');
  const title = old ? tr`Cambiar lugar` : tr`Guardar lugar`;
  dialog.setAttribute('aria-label', title);
  const where = el('input');
  Object.assign(where, { id: 'placeWhere', type: 'search', autocomplete: 'off', placeholder: tr`Calle, número o lugar`, value: street(spot?.detail) });
  const label = el('input');
  Object.assign(label, { id: 'placeName', type: 'text', autocomplete: 'off', maxLength: 24, placeholder: tr`Casa, trabajo, gimnasio…`, value: old?.name ?? name });
  const list = el('ul', 'results');
  list.hidden = true;
  const status = el('p', 'muted');
  status.setAttribute('role', 'status');
  const taken = () => saved.some((p) => p.id !== old?.id && plain(p.name) === plain(label.value));
  const check = () => {
    save.disabled = !spot || !label.value.trim() || taken();
    status.textContent = label.value.trim() && taken() ? tr`Ya tienes un lugar con ese nombre.` : '';
    for (const b of quick.children) b.setAttribute('aria-pressed', plain(b.textContent) === plain(label.value));
  };
  const choose = (p) => {
    spot = { ...p, detail: address(p) };
    where.value = street(spot.detail);
    search(''); // si había una búsqueda a medias, ya no hace falta
    list.hidden = true;
    check();
    if (!label.value.trim()) label.focus();
  };
  const say = (text) => { list.replaceChildren(el('li', '', el('p', 'muted', text))); list.hidden = false; };
  const search = placeSearch((found) => {
    if (!found.length) { say(tr`No se encuentra. Prueba a añadir el municipio.`); return; }
    list.replaceChildren(...found.slice(0, 5).map((p) => {
      const text = el('span', 'muted', street(p.detail));
      const b = button('', '', async () => {
        text.textContent = tr`Buscando…`;
        try { choose(await toPlace(p)); } catch { text.textContent = tr`No se ha podido situar. Prueba con otra dirección.`; }
      });
      b.append(el('span', '', el('strong', '', street(p.name)), text));
      return el('li', '', b);
    }));
    list.hidden = false;
  }, () => say(tr`El buscador de direcciones no responde.`));
  where.oninput = () => {
    spot = null; // hasta que se elige una de la lista no hay posición
    check();
    if (where.value.trim()) say(where.value.trim().length < 4 ? tr`Sigue escribiendo.` : tr`Buscando calles y lugares…`); else list.hidden = true;
    search(where.value);
  };
  const here = button('', 'here', async () => {
    say(tr`Buscando tu ubicación…`);
    try { choose(await whereAmI()); } catch (e) { say(e.message); }
  });
  here.innerHTML = document.querySelector('#qHere').innerHTML;
  here.setAttribute('aria-label', tr`Usar mi ubicación`);
  const quick = el('div', 'placeChips', ...USUAL.filter(([, text]) => old?.name === text || !saved.some((p) => plain(p.name) === plain(text)))
    .map(([, text]) => button(text, 'placeChip', () => { label.value = text; check(); })));
  label.oninput = check;
  const save = button(tr`Guardar`, 'main', () => {
    const name = label.value.trim();
    const tag = USUAL.find(([, text]) => plain(text) === plain(name))?.[0] ?? old?.tag;
    const now = { kind: 'place', id: spot.id, name, detail: spot.detail, lat: spot.lat, lon: spot.lon, tag };
    keep(old ? saved.map((p) => (p === old ? now : p)) : [...saved, now]);
    dialog.close();
    onMove(old ?? now, now);
    onSave(now);
  });
  for (const input of [where, label]) {
    input.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      if (input === where && !list.hidden) list.querySelector('button')?.click(); else if (!save.disabled) save.click();
    };
  }
  const caption = (input, text) => { const l = el('label', '', text); l.htmlFor = input.id; return l; };
  dialog.append(el('h2', '', title),
    el('div', '', caption(where, tr`Dirección`), el('div', 'withHere', where, here), list),
    el('div', '', caption(label, tr`Nombre`), label, quick), status,
    el('div', 'actions', save, button(tr`Cancelar`, '', () => dialog.close()),
      onRemove && button(tr`Quitar`, '', () => { dialog.close(); onRemove(); })));
  check();
  show(dialog);
  (spot ? label : where).focus();
  if (old) document.activeElement.blur(); // al cambiar uno no se sabe qué campo toca: sin teclado de entrada
}

/** Apartado «Mis lugares» de los ajustes: cambiar, ordenar, quitar y añadir. */
export function placesSection() {
  const box = el('section', 'myPlaces');
  let removed = null; // { list, p }: para deshacer
  const draw = () => {
    const rows = saved.map((p) => {
      const b = button('', '', () => openPlace({
        old: p,
        onSave: () => { removed = null; draw(); },
        onRemove: () => { removed = { list: saved, p }; keep(saved.filter((x) => x !== p)); draw(); },
      }));
      b.setAttribute('aria-label', tr`Cambiar ${p.name}: ${street(p.detail)}`);
      b.append(icon(p.tag), el('span', 'placeText', el('strong', '', p.name), el('span', 'muted', street(p.detail))));
      return el('li', '', b);
    });
    const undo = removed && el('div', 'undo', el('span', '', tr`Has quitado ${removed.p.name}.`), button(tr`Deshacer`, '', () => { keep(removed.list); removed = null; draw(); }));
    if (undo) undo.setAttribute('role', 'status');
    box.replaceChildren(...[
      el('h2', '', tr`Mis lugares`),
      rows.length ? el('ul', '', ...rows) : el('p', 'muted', tr`Guarda hasta ${MAX} sitios, como casa o el trabajo, para ponerlos de un toque. Se quedan solo en este móvil.`),
      undo,
      el('div', 'actions',
        saved.length < MAX ? button(tr`Añadir lugar`, '', () => openPlace({ onSave: () => { removed = null; draw(); } })) : null,
        saved.length > 1 ? button(tr`Ordenar`, '', () => openOrder({
          favs: saved, describe: (p) => street(p.detail), title: tr`Ordenar lugares`, help: tr`Arrastra cada lugar a su sitio.`,
          onChange: (list) => { removed = null; keep(list); draw(); },
        })) : null),
    ].filter(Boolean));
  };
  draw();
  return box;
}

/** La lista, para hacer sitio. */
export function openRoom(onClose = () => {}) {
  const dialog = el('dialog', 'days prefs');
  dialog.setAttribute('aria-label', tr`Mis lugares`);
  if (saved.length >= MAX) dialog.append(el('p', 'noticeText', tr`Ya tienes ${MAX} lugares, el máximo. Quita o cambia uno para guardar otro.`));
  dialog.addEventListener('close', onClose);
  dialog.append(placesSection(), button(tr`Cerrar`, '', () => dialog.close()));
  show(dialog);
}
