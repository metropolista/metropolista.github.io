// Ventana «Transbordo preferido» de un trayecto favorito: en qué estación se prefiere cambiar. El cálculo está en combine.js.
import { closeOutside } from './dialog.js';
import { tr } from './i18n.js';

const el = (tag, className = '', ...children) => { const n = document.createElement(tag); n.className = className; n.append(...children); return n; };

/** `find()` da las estaciones posibles [{ id, name, min }]. `onPick(id)`: null si no hay preferencia. */
export function openVia({ from, to, via, nameOf, stationName, find, onPick }) {
  const dialog = el('dialog', 'days via');
  dialog.setAttribute('aria-label', tr`Transbordo preferido`);
  const list = el('ul');
  const status = el('p', 'muted', tr`Buscando dónde se puede cambiar…`);
  status.setAttribute('role', 'status');
  const row = (id, name, min) => {
    const b = el('button', '', el('span', '', name), el('span', 'muted', min ? tr`unos ${min} min` : ''));
    b.type = 'button';
    b.setAttribute('aria-pressed', (via ?? null) === id);
    if ((via ?? null) === id) b.className = 'on';
    b.onclick = () => { dialog.close(); if ((via ?? null) !== id) onPick(id); };
    return el('li', '', b);
  };
  const draw = (stations) => list.replaceChildren(row(null, tr`Sin preferencia`), ...stations.map((s) => row(s.id, s.name, s.min)),
    ...(via && !stations.some((s) => s.id === via) ? [row(via, stationName(via))] : [])); // la elegida sigue a la vista aunque hoy no salga
  draw([]);
  find().then((stations) => {
    draw(stations);
    status.textContent = stations.length ? '' : tr`En este trayecto no hay transbordos de metro para elegir.`;
  }, () => { status.textContent = tr`No se han podido buscar los transbordos. Vuelve a intentarlo con conexión.`; });
  const close = el('button', '', tr`Cerrar`);
  close.type = 'button';
  close.onclick = () => dialog.close();
  dialog.append(el('h2', '', tr`Transbordo preferido`), el('p', 'muted', tr`Trayectos con tu transbordo preferido aparecerán primero, y los demás debajo.`), el('p', '', tr`Entre ${nameOf(from)} y ${nameOf(to)}`), list, status, close);
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
