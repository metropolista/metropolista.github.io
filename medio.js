// Menú del medio de transporte, con la casilla «Accesible», que vale con cualquiera de ellos. Es propio porque el desplegable del sistema no admite casillas.
import { tr } from './i18n.js';

const WHEELS = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="4" r="1.600"/><path d="M10 8v6h6l3 6M10 10.500h5M8 11.500a5 5 0 1 0 6.500 6.500"/></svg>';
const ARROW = '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';

/** `button` abre el menú, que se pone en `box`. `modes`: [[medio, texto]]. `state()` da { mode, access }; `pick(mode)` y `toggle()` los cambian. Devuelve la función que lo vuelve a pintar. */
export function createModeMenu({ button, box, modes, state, pick, toggle, el, btn }) {
  const items = modes.map(([mode, text]) => {
    const b = btn('', () => { close(true); pick(mode); });
    b.append(text, el('i', 'dot'));
    b.setAttribute('role', 'menuitemradio');
    return [mode, b];
  });
  const check = btn('', () => toggle());
  const label = el('span');
  label.innerHTML = WHEELS;
  label.append(tr`Accesible`);
  const mark = el('i', 'box');
  mark.innerHTML = CHECK;
  check.append(label, mark);
  check.setAttribute('role', 'menuitemcheckbox');
  const all = [...items.map(([, b]) => b), check];
  for (const b of all) b.tabIndex = -1;
  const rule = el('hr');
  box.append(...items.map(([, b]) => b), rule, check);
  box.setAttribute('role', 'menu');
  box.setAttribute('aria-label', tr`Medio de transporte`);

  const outside = (e) => { if (!box.contains(e.target) && !button.contains(e.target)) close(); };
  function close(back) {
    box.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside);
    if (back) button.focus();
  }
  button.onclick = () => {
    if (!box.hidden) { close(); return; }
    box.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside);
    (items.find(([m]) => m === state().mode)?.[1] ?? check).focus();
  };
  box.onkeydown = (e) => {
    const i = all.indexOf(document.activeElement);
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key];
    if (e.key === 'Escape') { e.preventDefault(); close(true); } else if (e.key === 'Tab') close();
    else if (to != null) { e.preventDefault(); all.at(to % all.length).focus(); }
  };
  return function paint() {
    const { mode, access } = state();
    const text = modes.find(([m]) => m === mode)?.[1] ?? '';
    button.innerHTML = `${access ? WHEELS : ''}<span></span>${ARROW}`;
    button.querySelector('span').textContent = text;
    button.setAttribute('aria-label', access ? tr`Medio de transporte: ${text}, accesible` : tr`Medio de transporte: ${text}`);
    for (const [m, b] of items) b.setAttribute('aria-checked', m === mode);
    check.setAttribute('aria-checked', !!access);
  };
}
