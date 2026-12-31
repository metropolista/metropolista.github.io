import { closeOutside } from './dialog.js';
import { tr } from './i18n.js';
// Lista para ordenar las favoritas, o los lugares, arrastrando: al momento desde el asa, o manteniendo pulsada la fila.
const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids);
  return n;
};
const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg>';

/** `onChange` recibe la lista en su nuevo orden cada vez que se suelta una. `extra(cosa)`: algo que tocar dentro de su fila. */
export function openOrder({ favs, describe, onChange, title = tr`Ordenar paradas`, extra = null, help = tr`Arrastra cada parada a su sitio.` }) {
  const dialog = el('dialog', 'days order');
  dialog.setAttribute('aria-label', title);
  const list = el('ul');
  const items = new Map();
  const save = () => onChange([...list.children].map((li) => items.get(li)));
  let drag = null; // { li, grab, y }
  let timer = 0;
  let start = 0;

  function begin(li, y) {
    drag = { li, grab: y - li.getBoundingClientRect().top, y };
    li.classList.add('lift');
    navigator.vibrate?.(10);
    requestAnimationFrame(frame);
  }
  function frame() {
    if (!drag) return;
    const { li, grab, y } = drag;
    const box = list.getBoundingClientRect();
    if (y < box.top + 40) list.scrollTop -= 6;
    if (y > box.bottom - 40) list.scrollTop += 6;
    li.style.transform = '';
    const top = y - grab;
    let prev = li.previousElementSibling;
    while (prev && top < prev.getBoundingClientRect().top + prev.offsetHeight / 2) {
      prev.before(li);
      prev = li.previousElementSibling;
    }
    let next = li.nextElementSibling;
    while (next && top + li.offsetHeight > next.getBoundingClientRect().top + next.offsetHeight / 2) {
      next.after(li);
      next = li.nextElementSibling;
    }
    li.style.transform = `translateY(${top - li.getBoundingClientRect().top}px)`;
    requestAnimationFrame(frame);
  }
  function drop() {
    if (!drag) return;
    drag.li.classList.remove('lift');
    drag.li.style.transform = '';
    drag = null;
    save();
  }

  for (const s of favs) {
    const grip = el('button', 'grip');
    grip.type = 'button';
    grip.innerHTML = GRIP;
    grip.setAttribute('aria-label', tr`Mover ${s.name}. Usa las flechas arriba y abajo`);
    const li = el('li', '', el('div', '', el('strong', '', s.name), el('div', 'muted', describe(s))), grip);
    const more = extra?.(s);
    if (more) li.firstChild.append(more);
    grip.hidden = favs.length < 2;
    items.set(li, s);
    li.addEventListener('pointerdown', (e) => {
      if (e.button || drag || grip.hidden || more?.contains(e.target)) return;
      start = e.clientY;
      clearTimeout(timer);
      const go = () => begin(li, start);
      if (grip.contains(e.target)) go(); else timer = setTimeout(go, 300);
    });
    li.addEventListener('contextmenu', (e) => e.preventDefault());
    grip.addEventListener('keydown', (e) => {
      const other = e.key === 'ArrowUp' ? li.previousElementSibling : e.key === 'ArrowDown' ? li.nextElementSibling : null;
      if (!other) return;
      e.preventDefault();
      if (e.key === 'ArrowUp') other.before(li); else other.after(li);
      grip.focus();
      save();
    });
    list.append(li);
  }
  // Con una fila levantada, el dedo la mueve a ella y no a la lista.
  list.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });

  const done = el('button', 'main', tr`Listo`);
  done.type = 'button';
  done.onclick = () => dialog.close();
  dialog.append(el('h2', '', title), el('p', 'muted', help), list, done);
  closeOutside(dialog);
  // En la ventana y no en la fila: al cambiarla de sitio deja de recibir los avisos del dedo.
  const off = new AbortController();
  addEventListener('pointermove', (e) => { if (drag) drag.y = e.clientY; else if (Math.abs(e.clientY - start) > 8) clearTimeout(timer); }, off);
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { clearTimeout(timer); drop(); }, off);
  dialog.onclose = () => { off.abort(); clearTimeout(timer); drag = null; dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
}
