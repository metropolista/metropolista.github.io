El repositorio es público y cada push a `main` se publica.

- Antes del primer push en una copia nueva: `git config core.hooksPath .githooks`. Así `scripts/revisar.py` frena el push si lleva claves o datos personales. No lo saltes con `--no-verify`.
- Nada de claves en el código ni en mensajes. Si un día hace falta una, va en las variables de entorno de Vercel y solo la lee `api/`.
- Nada de datos de una persona concreta: paradas o trayectos habituales, direcciones, correos. Los ejemplos, con sitios céntricos.
- Las copias de textos oficiales no se suben, solo sus huellas (`scripts/tarifas.json`).
- Todo texto visible va en tres idiomas: en español en el código, con la plantilla tr de `i18n.js`, y su traducción en `idioma-ca.js` (valenciano) e `idioma-en.js`. `python3 scripts/idiomas.py` dice qué falta.
- El conector (`api/mcp.mjs`) usa módulos de la app: si los cambias, pasa `node scripts/conector.mjs` antes de publicar.
