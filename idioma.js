// Idioma de la app. Se carga antes que nada: elige el idioma, trae sus textos y traduce lo que está escrito en el HTML.
// Los textos se escriben en español en el código; idioma-ca.js y idioma-en.js tienen las traducciones, con el español como clave.
(() => {
  let lang = '';
  try { lang = localStorage.getItem('idioma'); } catch { /* almacenamiento bloqueado */ }
  if (!['es', 'ca', 'en'].includes(lang)) {
    // La primera vez, el del móvil; si no es ninguno de los tres, inglés.
    const known = { es: 'es', ca: 'ca', va: 'ca', gl: 'es', eu: 'es', ast: 'es', en: 'en' };
    lang = (navigator.languages ?? [navigator.language]).map((l) => known[l.split('-')[0]]).find(Boolean) ?? 'en';
  }
  window.IDIOMA = { lang, texts: {} };
  document.documentElement.lang = lang;
  if (lang !== 'es') document.write(`<script src="idioma-${lang}.js"><\/script>`);
  /** Traduce los textos y etiquetas de un trozo de la página. */
  window.traducir = (root) => {
    const { texts } = window.IDIOMA;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const n = walk.currentNode;
      const key = n.data.replace(/\s+/g, ' ').trim();
      if (key && texts[key] && !n.parentElement.closest('script')) n.data = n.data.replace(/\S[\s\S]*\S|\S/, () => texts[key]);
    }
    for (const n of root.querySelectorAll('[placeholder],[aria-label],[title]')) {
      for (const a of ['placeholder', 'aria-label', 'title']) if (texts[n.getAttribute(a)]) n.setAttribute(a, texts[n.getAttribute(a)]);
    }
  };
})();
