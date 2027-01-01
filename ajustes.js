// Ajustes: la rueda de la cabecera. Para añadir una opción, otra entrada en `options`.
import { closeOutside } from './dialog.js';
import { shown } from './access.js';
import { placesSection } from './lugares.js';
import { locationOff, setLocation, setOrder, useLocation, wantsNearest } from './ubicacion.js';
import { mapApp, mapApps } from './maps.js';
import { showBikes } from './bicis.js';
import { metrobusOn, setMetrobus, setTrains, trainsOn } from './redes.js';
import { changed } from './tiempos.js';
import { openFeedback } from './comentarios.js';
import { openTimes } from './tiempos-ventana.js';
import { openCopy } from './copia.js';
import { tr, lang } from './i18n.js';

const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* almacenamiento bloqueado */ } };

const theme = window.TEMA ?? { choice: 'light' }; // tema.js; falta si la página es una copia anterior

const BLOCKED = tr`El navegador no deja usar la ubicación. Permítela para esta página en los ajustes del navegador o del móvil.`;

/** Cada opción: título, valores [valor, texto, nombre completo para lectores de pantalla], el actual y qué hacer al elegir otro.
 * `note`: explicación debajo. Si `pick` devuelve una promesa, al acabar se vuelven a pintar todas, con el aviso que traiga. */
const options = () => [
  {
    title: tr`Lengua`,
    values: [['ca', 'Val', 'Valencià'], ['es', 'Cast', 'Castellano'], ['en', 'Eng', 'English']],
    current: lang,
    pick: (id) => { save('idioma', id); location.reload(); },
  },
  {
    title: tr`Tema`,
    values: [['light', tr`Claro`], ['dark', tr`Oscuro`], ['auto', tr`Automático`]],
    current: theme.choice,
    note: theme.choice === 'auto' ? tr`Claro de 7:00 a 22:00 y oscuro por la noche.` : '',
    pick: async (value) => { save('tema', value); theme.choice = value; }, // promesa: así se pinta o se quita la nota
  },
  {
    title: tr`Usar mi ubicación`,
    values: [['si', tr`Sí`], ['no', tr`No`]],
    current: useLocation() ? 'si' : 'no',
    note: locationOff() ? tr`La app no la usa, salvo si tocas un botón de ubicación.` : tr`Para «Cerca de mí», ordenar tus paradas y empezar los trayectos donde estás. La app no la guarda.`,
    pick: (value) => setLocation(value === 'si').then((ok) => (ok ? '' : BLOCKED)),
  },
  {
    title: tr`Orden de las paradas`,
    values: [['cerca', tr`Por cercanía`], ['mio', tr`Mi orden`]],
    current: wantsNearest() ? 'cerca' : 'mio',
    note: wantsNearest() && !useLocation() ? tr`Sin tu ubicación se usa tu orden.` : '',
    pick: (value) => setOrder(value).then((ok) => (ok ? '' : BLOCKED)),
  },
  ...(mapApps.length > 1 ? [{
    title: tr`App de mapas`,
    values: mapApps.map((id) => [id, { google: 'Google Maps', apple: tr`Mapas de Apple`, otra: tr`Otra` }[id]]),
    current: mapApp(),
    note: mapApp() === 'otra' ? tr`Se abre la que tengas en el móvil, solo con el punto de llegada: la ruta a pie se pide allí.` : tr`La que se abre al tocar «Camino en Maps».`,
    pick: async (value) => { save('mapas', value); dispatchEvent(new Event('hashchange')); },
  }] : []),
  {
    title: tr`Mostrar accesibilidad`,
    values: [['si', tr`Sí`], ['no', tr`No`]],
    current: shown() ? 'si' : 'no',
    pick: (value) => { save('accesibilidad', value); dispatchEvent(new Event('hashchange')); }, // vuelve a pintar lo que se ve
  },
  {
    title: tr`Autobuses de MetroBus`,
    values: [['si', tr`Sí`], ['no', tr`No`]],
    current: metrobusOn() ? 'si' : 'no',
    note: metrobusOn() ? tr`Los amarillos, que unen València con los pueblos de alrededor. En las paradas, los trayectos y «Cerca de mí».` : tr`Tus paradas y trayectos de MetroBus no se borran: vuelven al activarlo.`,
    pick: (value) => { setMetrobus(value === 'si'); location.reload(); },
  },
  {
    title: tr`Trenes de Cercanías`,
    values: [['si', tr`Sí`], ['no', tr`No`]],
    current: trainsOn() ? 'si' : 'no',
    note: trainsOn() ? tr`En las paradas, los trayectos y «Cerca de mí». Con «Solo metro» no salen.` : tr`Tus estaciones y trayectos en tren no se borran: vuelven al activarlo.`,
    pick: (value) => { setTrains(value === 'si'); location.reload(); },
  },
  {
    title: tr`Bicis de Valenbisi`,
    values: [['si', tr`Sí`], ['no', tr`No`]],
    current: showBikes() ? 'si' : 'no',
    note: tr`Bicis y huecos libres en «Cerca de mí».`,
    pick: (value) => { save('bicis', value); dispatchEvent(new Event('hashchange')); },
  },
];

/** Título y fila de botones, de los que solo hay uno elegido. */
function section({ title, values, current, pick, note }, repaint) {
  const head = document.createElement('h2');
  head.textContent = title;
  const row = document.createElement('div');
  row.className = 'choice';
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', title);
  row.append(...values.map(([value, text, name]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.setAttribute('aria-pressed', value === current);
    if (name) b.setAttribute('aria-label', name);
    b.onclick = () => {
      if (b.getAttribute('aria-pressed') === 'true') return;
      for (const x of row.children) x.setAttribute('aria-pressed', x === b);
      pick(value)?.then?.((problem) => repaint(title, problem));
    };
    return b;
  }));
  if (!note) return [head, row];
  const text = document.createElement('p');
  text.className = 'muted';
  text.setAttribute('role', 'status');
  text.textContent = note;
  return [head, row, text];
}

/** Botón «Actualizar app». `update` busca una versión nueva y, si la hay, recarga; si no, devuelve false. */
function updateButton(update) {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-live', 'polite');
  b.textContent = tr`Actualizar app`;
  b.onclick = async () => {
    if (b.getAttribute('aria-busy') === 'true') return;
    b.setAttribute('aria-busy', 'true');
    b.textContent = tr`Buscando…`;
    b.textContent = await update().then((found) => (found ? tr`Actualizando…` : tr`Ya tienes la última versión`), () => tr`No se ha podido comprobar. Prueba con conexión.`);
    b.removeAttribute('aria-busy');
  };
  return b;
}

/** Entrada a la ventana de los tiempos, con lo que hay puesto. */
function timesButton() {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'inside';
  const now = document.createElement('span');
  now.className = 'muted';
  const draw = () => { now.textContent = changed() ? tr`Personalizados` : tr`Por defecto`; };
  draw();
  b.append(tr`Tiempos de los trayectos`, now);
  b.onclick = () => openTimes((different) => { draw(); if (different) dispatchEvent(new Event('hashchange')); }); // vuelve a calcular lo que se ve
  return b;
}

/** Entrada a la ventana de los trayectos favoritos: orden y transbordo preferido. */
function tripsButton(open) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'inside';
  const what = document.createElement('span');
  what.className = 'muted';
  what.textContent = tr`Orden y transbordos`;
  b.append(tr`Trayectos favoritos`, what);
  b.onclick = open;
  return b;
}

/** Entrada a la copia de seguridad (copia.js). */
function copyButton() {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'inside';
  const what = document.createElement('span');
  what.className = 'muted';
  what.textContent = tr`Favoritos y ajustes`;
  b.append(tr`Copia de seguridad`, what);
  b.onclick = openCopy;
  return b;
}

/** Ayuda para el viaje: el letrero de cada tren y el billete. Cierra los ajustes y abre su pantalla. */
function helpButtons(close) {
  const head = document.createElement('h2');
  head.textContent = tr`Ayuda`;
  const row = document.createElement('div');
  row.className = 'helpLinks';
  row.append(...[[tr`Qué tren coger`, '#/tren'], [tr`Qué billete necesitas`, '#/tarjetas']].map(([text, hash]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.onclick = () => { close(); location.hash = hash; };
    return b;
  }));
  return [head, row];
}

/** Arriba del todo, para que se vea sin buscarlo. */
function feedbackButton() {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'main tell';
  b.textContent = tr`Reportar un error o enviar comentarios`;
  b.onclick = openFeedback;
  return b;
}

export function openSettings({ update, trips }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'days prefs';
  dialog.setAttribute('aria-label', tr`Ajustes`);
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = tr`Cerrar`;
  close.onclick = () => dialog.close();
  const list = document.createElement('div');
  list.className = 'prefList';
  const paint = (title, problem) => {
    list.replaceChildren(...options().flatMap((o) => section(problem && o.title === title ? { ...o, note: problem } : o, paint)));
    if (title) [...list.querySelectorAll('.choice')].find((r) => r.getAttribute('aria-label') === title)?.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
  };
  paint();
  dialog.append(feedbackButton(), ...helpButtons(() => dialog.close()), placesSection(), list, ...(trips ? [tripsButton(trips)] : []), timesButton(), copyButton(), updateButton(update), close);
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
