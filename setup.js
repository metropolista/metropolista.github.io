// Paradas cerca de un sitio, o propuestas desde un enlace, para elegir las favoritas.
import { metres, walkMinutes } from './planner.js';
import { closeOutside } from './dialog.js';
import { tr } from './i18n.js';
import { nameOf } from './calles.js';

const LIMITS = { metro: { first: 3, more: 4, max: 2000 }, bus: { first: 4, more: 6, max: 800 }, amb: { first: 2, more: 6, max: 800 }, tren: { first: 1, more: 2, max: 3000 } };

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

/** `at`: sitio cuyas paradas se enseñan. `proposed`: paradas que llegan ya elegidas desde un enlace. `onSave` recibe la lista completa de favoritas. */
export function openSetup({ stops, favs, describe, onSave, at = null, proposed = [] }) {
  const chosen = new Map([...favs, ...proposed].map((s) => [key(s), s]));
  const dialog = el('dialog', 'days setup');
  dialog.setAttribute('aria-labelledby', 'setupTitle');
  const title = el('h2', '', at?.here ? tr`Paradas cerca de ti` : at ? tr`Paradas cerca de ${nameOf(at)}` : tr`Paradas propuestas`);
  title.id = 'setupTitle';
  const places = el('div', 'places');
  const save = button('', 'main', () => {
    dialog.close();
    const old = favs.filter((s) => chosen.has(key(s)));
    onSave([...old, ...[...chosen.values()].filter((s) => !old.some((o) => key(o) === key(s)))]);
  });
  const count = () => {
    const added = [...chosen.keys()].filter((k) => !favs.some((f) => key(f) === k)).length;
    const removed = favs.some((f) => !chosen.has(key(f)));
    save.disabled = !added && !removed;
    save.textContent = removed ? tr`Guardar cambios` : added ? added === 1 ? tr`Añadir 1 parada` : tr`Añadir ${added} paradas` : tr`Marca alguna`;
  };

  function option(s, detail) {
    const box = el('input');
    box.type = 'checkbox';
    box.checked = chosen.has(key(s));
    box.onchange = () => {
      if (box.checked) chosen.set(key(s), s); else chosen.delete(key(s));
      count();
    };
    return el('li', '', el('label', '', box, el('span', '', el('strong', '', s.name), el('span', 'muted', [describe(s), detail].filter(Boolean).join(' · ')))));
  }
  function group(kind) {
    const { first, more, max } = LIMITS[kind];
    const near = stops.filter((s) => s.kind === kind && s.lines && Number.isFinite(s.lat)).map((s) => ({ s, m: metres(at, s) })).filter((x) => x.m <= max).sort((a, b) => a.m - b.m);
    if (['tren', 'amb'].includes(kind) && !near.length) return null; // en muchos sitios no hay: sobra decirlo
    const list = el('ul');
    let shown = 0;
    const next = button(tr`Ver más`, 'more', () => add(more));
    const add = (n) => {
      list.append(...near.slice(shown, shown + n).map(({ s, m }) => option(s, tr`${Math.max(1, walkMinutes(m))} min andando`)));
      shown += n;
      next.hidden = shown >= near.length;
    };
    add(first);
    return el('div', '', el('h3', '', { metro: 'Metro', bus: 'Bus', amb: 'MetroBus', tren: tr`Cercanías` }[kind]), near.length ? list : el('p', 'muted', kind === 'metro' ? tr`No hay metro cerca.` : tr`No hay bus cerca.`), next);
  }
  if (at) places.append(...[group('metro'), group('bus'), group('amb'), group('tren')].filter(Boolean));
  if (proposed.length) places.append(el('section', '', el('ul', '', ...proposed.map((s) => option(s)))));
  count();
  dialog.append(title, places, el('div', 'actions', save, button(tr`Cancelar`, '', () => dialog.close())));
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  title.tabIndex = -1;
  title.focus();
}
