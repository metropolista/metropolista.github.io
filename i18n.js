// Textos en el idioma elegido (idioma.js). Fuera de la página, en el conector, siempre en español.
const { lang: chosen = 'es', texts = {} } = globalThis.IDIOMA ?? {};
// Si no se han podido cargar las traducciones, todo en español.
export const lang = Object.keys(texts).length ? chosen : 'es';
export const locale = { es: 'es-ES', ca: 'ca-ES', en: 'en-GB' }[lang];
/** La plantilla «Salidas de ${x}» busca «Salidas de {}». En la traducción, {} son los valores en el mismo orden; {1}, {2}… en otro. */
export function tr(parts, ...values) {
  const text = texts[parts.join('{}')];
  if (text == null) return String.raw({ raw: parts }, ...values);
  let i = 0;
  return text.replace(/(\bde )?\{(\d*)\}/gi, (_, de = '', n) => {
    const value = String(values[n ? n - 1 : i++]);
    // En valenciano, «d’Àngel Guimerà» y no «de Àngel Guimerà».
    return (de && lang === 'ca' && /^h?[aeiouàèéíòóú]/i.test(value) ? `${de[0]}’` : de) + value;
  });
}
