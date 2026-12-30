// Idioma y tema, detrás de un solo botón de la cabecera.
import { closeOutside } from './dialog.js';
import { tr, lang } from './i18n.js';

// Con qué se reconoce cada idioma; el nombre completo, para los lectores de pantalla.
const LANGS = [['ca', 'à', 'Valencià'], ['es', 'ñ', 'Español'], ['en', '&', 'English']];
const SIGNS = LANGS.every(([, mark]) => mark.length === 1);
const button = document.querySelector('#settings');
const save = (key, value) => { try { localStorage.setItem(key, value); } catch { /* almacenamiento bloqueado */ } };

button.textContent = LANGS.find(([id]) => id === lang)[1];
button.classList.toggle('sign', SIGNS);

export function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]').content = theme === 'light' ? '#faf7fd' : '#120e1f';
}

/** Fila de botones de los que solo hay uno elegido. `options`: [valor, texto, nombre completo]. */
function choice(options, current, onPick, cls = '') {
  const row = document.createElement('div');
  row.className = 'pick2';
  row.append(...options.map(([value, text, name]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = text;
    b.setAttribute('aria-pressed', value === current);
    if (name) { b.setAttribute('aria-label', name); b.lang = value; }
    b.onclick = () => {
      for (const x of row.children) x.setAttribute('aria-pressed', x === b);
      onPick(value);
    };
    return b;
  }));
  return row;
}

export function openSettings() {
  const dialog = document.createElement('dialog');
  dialog.className = 'days prefs';
  dialog.setAttribute('aria-label', tr`Idioma y tema`);
  const title = (text) => { const h = document.createElement('h2'); h.textContent = text; return h; };
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = tr`Cerrar`;
  close.onclick = () => dialog.close();
  dialog.append(
    title(tr`Idioma`), choice(LANGS, lang, (id) => { if (id === lang) dialog.close(); else { save('idioma', id); location.reload(); } }, SIGNS ? 'sign' : ''),
    title(tr`Tema`), choice([['dark', tr`Oscuro`], ['light', tr`Claro`]], document.documentElement.dataset.theme, (theme) => { save('tema', theme); setTheme(theme); }),
    close);
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
