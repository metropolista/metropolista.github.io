// Ventana «Reportar un error o enviar comentarios» de los ajustes. El mensaje va a un buzón privado (api/comentarios.mjs).
import { closeOutside } from './dialog.js';
import { LIVE_API } from './sources.js';
import { lang, tr } from './i18n.js';

const MAX = 2000; // el mismo tope que api/comentarios.mjs
const draft = { kind: 'error', text: '' }; // si se cierra sin querer o no hay conexión, lo escrito sigue ahí

const el = (tag, className = '', ...children) => { const n = document.createElement(tag); n.className = className; n.append(...children); return n; };
const button = (text, onclick) => { const b = el('button', '', text); b.type = 'button'; b.onclick = onclick; return b; };

const kinds = () => ({
  error: [tr`Un error`, tr`¿Qué ha fallado y en qué pantalla?`, tr`También se envían tu navegador, el tamaño de la pantalla, la lengua y el tema, para encontrar el fallo.`],
  comentario: [tr`Un comentario`, tr`¿Qué te gusta, qué cambiarías o qué echas en falta?`, ''],
});

/** Nada de la pantalla abierta: su enlace puede llevar direcciones. */
const device = () => ({ lengua: lang, tema: document.documentElement.dataset.theme ?? '', pantalla: `${innerWidth}x${innerHeight}` });

export function openFeedback() {
  const title = tr`Reportar un error o enviar comentarios`;
  const dialog = el('dialog', 'days feedback');
  dialog.setAttribute('aria-label', title);
  const label = el('label');
  label.htmlFor = 'feedbackText';
  const area = el('textarea');
  area.id = 'feedbackText';
  area.rows = 5;
  area.maxLength = MAX;
  area.value = draft.text;
  const extra = el('p', 'muted');
  const status = el('p');
  status.setAttribute('role', 'status');
  const row = el('div', 'choice');
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', title);
  const choices = Object.entries(kinds()).map(([kind, [name]]) => [kind, button(name, () => { draft.kind = kind; draw(); })]);
  row.append(...choices.map(([, b]) => b));
  const draw = () => {
    for (const [kind, b] of choices) b.setAttribute('aria-pressed', kind === draft.kind);
    [, label.textContent, extra.textContent] = kinds()[draft.kind];
    extra.hidden = !extra.textContent;
  };
  area.oninput = () => { draft.text = area.value; status.textContent = ''; };
  const close = button(tr`Cerrar`, () => dialog.close());
  const send = button(tr`Enviar`, async () => {
    if (send.getAttribute('aria-busy') === 'true') return;
    const { kind, text } = draft;
    if (!text.trim()) { status.textContent = tr`Escribe algo antes de enviarlo.`; area.focus(); return; }
    send.setAttribute('aria-busy', 'true');
    area.readOnly = true;
    status.textContent = tr`Enviando…`;
    let code = 0;
    try {
      const r = await fetch(`${LIVE_API}/api/comentarios`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tipo: kind, texto: text, ...(kind === 'error' ? { movil: device() } : {}) }),
        signal: AbortSignal.timeout(15000),
      });
      code = r.status;
    } catch { /* sin conexión o sin respuesta */ }
    send.removeAttribute('aria-busy');
    area.readOnly = false;
    if (code === 201) {
      draft.text = '';
      const thanks = el('p', '', tr`Enviado. ¡Gracias! Lo leeremos pronto.`);
      thanks.setAttribute('role', 'status');
      dialog.replaceChildren(el('h2', '', title), thanks, close);
      close.focus();
      return;
    }
    status.textContent = code === 429
      ? tr`Ahora mismo no caben más mensajes. Lo que has escrito sigue aquí: prueba más tarde.`
      : tr`No se ha podido enviar. Lo que has escrito sigue aquí: prueba otra vez.`;
  });
  send.className = 'main';
  draw();
  dialog.append(el('h2', '', title), row, el('div', '', label, area), extra,
    el('p', 'muted', tr`Sin cuenta ni correo. Como no sabemos quién eres, no podremos contestarte. No escribas datos personales: los enlaces y los correos se quitan.`), status, send, close);
  closeOutside(dialog);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
