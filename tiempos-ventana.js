// Ventana «Tiempos de los trayectos» de los ajustes: qué tiempos se usan y cómo cambiarlos (tiempos.js).
import { closeOutside } from './dialog.js';
import { changed, DEFAULTS, setTimes, step, times } from './tiempos.js';
import { locale, tr } from './i18n.js';

const el = (tag, className = '', ...children) => { const n = document.createElement(tag); n.className = className; n.append(...children); return n; };
const button = (text, onclick) => { const b = el('button', '', text); b.type = 'button'; b.onclick = onclick; return b; };
const amount = (k, value) => `${value.toLocaleString(locale)} ${k === 'pace' ? 'km/h' : 'min'}`;

const names = () => [
  ['pace', tr`Paso al andar`],
  ['gate', tr`Entrar o salir de una estación bajo tierra`],
  ['airport', tr`Del andén del aeropuerto a la terminal`],
  ['sameFloor', tr`Cambiar de tren en el mismo piso`],
  ['otherFloor', tr`Cambiar de tren en otro piso`],
];

function row(k, name, onChange) {
  const value = el('output');
  const usual = el('small', 'muted');
  const move = (way, sign, label) => {
    const b = button(sign, () => {
      const next = step(k, way);
      if (next == null) return;
      setTimes({ [k]: next });
      onChange();
    });
    b.setAttribute('aria-label', label);
    return b;
  };
  const less = move(-1, '−', tr`Menos: ${name}`);
  const more = move(1, '+', tr`Más: ${name}`);
  const draw = () => {
    value.textContent = amount(k, times[k]);
    usual.textContent = times[k] === DEFAULTS[k] ? '' : tr`Por defecto, ${amount(k, DEFAULTS[k])}`;
    // Sin `disabled`, que quitaría el foco al llegar al tope.
    less.setAttribute('aria-disabled', step(k, -1) == null);
    more.setAttribute('aria-disabled', step(k, 1) == null);
  };
  return { node: el('li', '', el('div', '', el('span', '', name), usual), el('div', 'stepper', less, value, more)), draw };
}

/** `onClose(hayCambios)`: se llama al cerrar, para volver a calcular lo que se ve si hace falta. */
export function openTimes(onClose) {
  const before = JSON.stringify(times);
  const dialog = el('dialog', 'days times');
  dialog.setAttribute('aria-label', tr`Tiempos de los trayectos`);
  let removed = null; // lo que había antes de volver a los de por defecto
  const reset = button(tr`Volver a los tiempos por defecto`, () => { removed = { ...times }; setTimes(DEFAULTS); draw(); undo.querySelector('button').focus({ preventScroll: true }); });
  const undo = el('div', 'undo', el('span', '', tr`Tiempos por defecto.`), button(tr`Deshacer`, () => { setTimes(removed); removed = null; draw(); reset.focus({ preventScroll: true }); }));
  undo.setAttribute('role', 'status');
  const rows = names().map(([k, name]) => row(k, name, () => { removed = null; draw(); }));
  const draw = () => {
    rows.forEach((r) => r.draw());
    reset.hidden = !changed();
    undo.hidden = !removed;
  };
  const body = el('div', 'timesBody', el('h2', '', tr`Tiempos de los trayectos`),
    el('p', 'muted', tr`Son estimaciones nuestras, no datos de Metrovalencia ni de la EMT. Lo que cambies se queda en este móvil; en Claude se usan los de por defecto.`));
  body.append(el('ul', '', ...rows.map((r) => r.node)), el('h3', '', tr`Siempre igual`),
    el('p', 'muted', tr`Al cambiar por la calle se dejan de 1 a 3 minutos de margen. Se buscan estaciones a 1,5 km como mucho, paradas de bus a 800 m y cambios entre paradas a 350 m.`));
  draw();
  dialog.append(body, undo, reset, button(tr`Cerrar`, () => dialog.close()));
  closeOutside(dialog);
  dialog.onclose = () => { dialog.remove(); onClose(JSON.stringify(times) !== before); };
  document.body.append(dialog);
  dialog.showModal();
}
