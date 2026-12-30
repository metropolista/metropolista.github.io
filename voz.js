// Dictado por voz en un campo, con el reconocimiento que ya trae el navegador. Solo escribe el texto: la persona elige entre los resultados.
import { lang, tr } from './i18n.js';

const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
// En iPhone y iPad deja de oír tras la primera vez (bugs.webkit.org 321436). Allí el teclado ya trae su micrófono.
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const VOICE = { es: 'es-ES', ca: 'ca-ES', en: 'en-GB' }[lang];
const MIC = '<path d="M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21"/>';
const CROSS = '<path d="M6 6l12 12M18 6L6 18"/>';
let stopOther = null; // solo se escucha en un campo a la vez

/** Pone en el campo un micrófono cuando está vacío y una X cuando hay texto. `say(texto)` enseña un aviso bajo el campo. */
export function addVoice(input, say) {
  if (!Recognition || apple) return;
  const box = document.createElement('div');
  box.className = 'speakable';
  input.replaceWith(box);
  const button = (cls, icon, label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${icon}</svg>`;
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  };
  const name = document.querySelector(`label[for="${input.id}"]`).textContent;
  const mic = button('mic', MIC, tr`Dictar ${name}`);
  const clear = button('wipe', CROSS, tr`Borrar ${name}`);
  box.append(input, mic, clear);
  const type = (text) => { input.value = text; input.dispatchEvent(new Event('input', { bubbles: true })); };
  clear.onclick = () => { type(''); input.focus(); };

  const hint = input.placeholder;
  let session = null;
  const end = () => {
    session = null;
    stopOther = null;
    box.classList.remove('listening');
    mic.setAttribute('aria-pressed', 'false');
    input.placeholder = hint;
    input.readOnly = false;
  };
  mic.setAttribute('aria-pressed', 'false');
  mic.onclick = () => {
    if (session) { session.stop(); return; }
    stopOther?.();
    const r = new Recognition();
    Object.assign(r, { lang: VOICE, interimResults: true, continuous: false, maxAlternatives: 1 });
    let heard = '';
    let problem = '';
    r.onresult = (e) => {
      if (session !== r) return;
      heard = [...e.results].map((x) => x[0].transcript).join('').replace(/\s+/g, ' ').trim().replace(/[.,]+$/, '');
      input.value = heard;
    };
    r.onerror = (e) => {
      if (e.error === 'aborted') return;
      problem = { 'not-allowed': tr`Sin permiso para el micrófono. Puedes escribirlo.`, 'audio-capture': tr`No se encuentra ningún micrófono.`, 'no-speech': tr`No se ha oído nada. Prueba otra vez.` }[e.error] ?? tr`El dictado no funciona ahora. Puedes escribirlo.`;
      if (['service-not-allowed', 'language-not-supported'].includes(e.error)) mic.remove(); // aquí no va a funcionar
    };
    r.onend = () => {
      if (session !== r) return;
      end();
      if (heard) type(heard); else say(problem || tr`No se ha oído nada. Prueba otra vez.`);
    };
    session = r;
    stopOther = () => { input.value = ''; end(); r.abort(); };
    box.classList.add('listening');
    mic.setAttribute('aria-pressed', 'true');
    input.placeholder = tr`Te escucho…`;
    input.readOnly = true; // que no salga el teclado mientras se habla
    say('');
    try { r.start(); } catch { end(); say(tr`El dictado no funciona ahora. Puedes escribirlo.`); }
  };
  addEventListener('hashchange', () => { if (session) stopOther(); });
}
