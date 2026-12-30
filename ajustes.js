// Ajustes: la rueda de la cabecera. Para añadir una opción, otra entrada en `options`.
import { closeOutside } from './dialog.js';
import { shown } from './access.js';
import { placesSection } from './lugares.js';
import { tr, lang } from './i18n.js';

const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* almacenamiento bloqueado */ } };

export function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = theme === 'light' ? '#faf7fd' : '#120e1f';
}

/** Cada opción: título, valores [valor, texto, nombre completo para lectores de pantalla], el actual y qué hacer al elegir otro. */
const options = () => [
  {
    title: tr`Idioma`,
    values: [['ca', 'Val', 'Valencià'], ['es', 'Esp', 'Español'], ['en', 'Eng', 'English']],
    current: lang,
    pick: (id) => { save('idioma', id); location.reload(); },
  },
  {
    title: tr`Tema`,
    values: [['light', tr`Claro`], ['dark', tr`Oscuro`]],
    current: document.documentElement.dataset.theme,
    pick: (theme) => { save('tema', theme); setTheme(theme); },
  },
  {
    title: tr`Mostrar accesibilidad`,
    values: [['si', tr`Sí`], ['no', tr`No`]],
    current: shown() ? 'si' : 'no',
    pick: (value) => { save('accesibilidad', value); dispatchEvent(new Event('hashchange')); }, // vuelve a pintar lo que se ve
  },
];

/** Título y fila de botones, de los que solo hay uno elegido. */
function section({ title, values, current, pick }) {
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
      pick(value);
    };
    return b;
  }));
  return [head, row];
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

export function openSettings({ update }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'days prefs';
  dialog.setAttribute('aria-label', tr`Ajustes`);
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = tr`Cerrar`;
  close.onclick = () => dialog.close();
  dialog.append(placesSection(), ...options().flatMap(section), updateButton(update), close);
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
