# Metropolista

Próximas salidas de Metrovalencia y de la EMT y combinaciones de origen a destino. Página estática, sin compilación; solo los retrasos del metro pasan por una función en Vercel. No es una app oficial.

- Horarios: GTFS oficiales de Metrovalencia y de la EMT (datos abiertos de València), convertidos en `horarios/` por `scripts/horarios.py`, que también genera `network.js`. Un flujo de GitHub Actions los contrasta con la fuente cada noche, publica los cambios y falla (GitHub avisa por correo) si algo ha cambiado de forma, si un horario caduca o si una fuente lleva cinco días sin responder (`scripts/contraste.py`). Si falta, se usan las próximas salidas del Geoportal.
- Listado de paradas: el de los mismos GTFS (`horarios/<red>/paradas.json`).
- Llegadas de bus: el servicio que usa la web de la EMT, sin documentación oficial; puede cambiar sin aviso.
- Retrasos de metro: la web de Metrovalencia, a través de `api/metro.mjs`, desplegado en Vercel (proyecto `metropolista-app`). Si falla, se muestra el horario previsto. Las estaciones que se piden a la vez van en una sola petición (`?ids=10,25`), y cada una se consulta a Metrovalencia como mucho cada 20 segundos por servidor en marcha. Con la app abierta se piden cada 30 segundos, solo las de las paradas que se ven o están a punto de verse.
- Sin cobertura (`sw.js`): copia de lo que se usa y del horario de las favoritas. Manda siempre la red; no hace falta cambiar nada al publicar una versión.
- Zona del billete (`zones.js`): zona de cada estación del GTFS de Metrovalencia y reglas de su web. Si falta un dato, no se muestra nada. `scripts/tarifas.py` compara a diario las reglas y tarifas oficiales con las revisadas y avisa si cambian.
- Qué billete necesitas (`tarjetas.js`, `#/tarjetas`): precios escritos a mano, vigilados por `scripts/tarifas.py`. Pasada la fecha `UNTIL` dejan de mostrarse hasta que se revisen.
- Plano (`plano.js`, `#/plano`): dibujo propio, no el oficial. Si Metrovalencia abre una estación hay que colocarla ahí a mano; mientras tanto, no sale en el plano. `rotulos.js` coloca los nombres y los números de línea que caben en cada momento, primero los de las estaciones con más combinaciones.
- Qué tren coger (`chuleta.js`, `rumbos.js`, `#/tren`): letreros que sirven y que no en cada trayecto favorito, sacados de `horarios/metro/viajes-*.json`; ninguno está escrito a mano. Izquierda y derecha, como en `plano.js`.
- Transbordo preferido (`transbordo.js`): estación que se elige en cada trayecto favorito (`via`). `planCombined` busca además viajes que cambian ahí y los pone delante, sin quitar los demás; solo si llegan como mucho media hora después que el más rápido.
- Avisos (`alerts.js`): incidencias de la web de la EMT y, a través de `api/avisos.mjs`, de la de Metrovalencia. Ninguna de las dos fuentes está documentada.
- Avisos en los trayectos (`alertsForPlan` en `alerts.js`): solo los de las líneas de cada viaje y a la hora en que se hace.
- Días con cambios (`specialDays` en `alerts.js`): festivos y noches con más servicio salen de comparar los días del horario publicado (`scripts/especiales.py` genera `horarios/<red>/especiales.json`); huelgas, Fallas y Nochevieja, de las noticias de Metrovalencia (`parseNews` en `api/avisos.mjs`) y de los avisos de la EMT. `fechas.js` lee los días que nombra cada texto. `festivos.js` solo pone el nombre.
- Accesibilidad (`access.js`): plataformas y averías de ascensor, de la web de Metrovalencia; sitio de ascensores y accesos, de OpenStreetMap (`scripts/accesos.py` genera `accesos.json` a diario). Lo que no consta se dice.
- Entradas y salidas de las estaciones (`salidas.js`): posición y nombre de OpenStreetMap, contrastados a diario con las bocas del Ajuntament de València (`scripts/salidas.py` genera `salidas.json`). Si dos quedan casi igual de cerca se nombran las dos; si no consta el nombre, se enseñan en un mapa de OpenFreeMap.
- Trayecto en marcha (`follow.js`): usa la ubicación si es precisa (100 m o menos); si no, estima con el horario y lo avisa.
- Mapa de "Cerca de mí" (`near.js`): teselas de OpenFreeMap con MapLibre GL, incluido en `vendor/maplibre/` y cargado solo al abrir el mapa.
- Letra del nombre: Righteous, incluida en `vendor/righteous/` con su licencia (SIL OFL). Solo se usa en la cabecera y la portada.
- Claves y datos personales (`scripts/revisar.py`): se buscan antes de cada push (`git config core.hooksPath .githooks`), otra vez en GitHub y antes de publicar los horarios de cada noche. Si aparece algo, no se sube.

Las favoritas y los lugares con nombre (`lugares.js`, cinco como mucho) se guardan solo en cada dispositivo. Para probarla: `python3 -m http.server` y abrir `http://localhost:8000`.

`api/mcp.mjs` es un conector MCP para preguntar desde Claude y otras apps de IA: `https://metropolista-app.vercel.app/api/mcp`, sin inicio de sesión y con un límite de consultas por minuto. Lo que se guarda y se envía está en `privacidad.html`: actualízalo si cambia. Las direcciones las sitúa él (`findAddress` en `places.js`): si unas coordenadas llevan una dirección en el nombre, manda la dirección, y si el portal no existe lo dice en vez de dar otro punto. `scripts/direcciones.mjs` lo comprueba cada noche con direcciones conocidas. Usa los mismos módulos que la app y devuelve enlaces `#/ir/<origen>/<destino>/<medio>` `#/parada/<red>/<código>` y `#/favoritas/<red>:<código>,…`. `guardar_favoritos` prepara un enlace `#/guardar/…` (`enlace.js`) con lugares, trayectos y paradas; la app lo enseña y lo guarda solo si se confirma (`guardar.js`). Lleva un control al final: si el enlace llega cortado o cambiado, se rechaza. La EMT no responde a Vercel, así que ahí el bus sale con horario previsto.

`network.js` contiene el orden de las estaciones y los minutos entre ellas. Las combinaciones con metro las calcula `combine.js` con todos los viajes del día (`horarios/<red>/viajes-*.json`) y los retrasos en directo; las de solo bus, el planificador de la EMT. `planner.js` solo se usa para el metro si falta ese horario. Qué trayecto conviene más se decide en `cambios.js`: hora de llegada más la incomodidad de andar y de cada cambio. Las estaciones subterráneas suman 3 minutos al entrar o salir a la calle, y un cambio de tren pide 3 minutos en el mismo piso y 4 si hay que cambiar de piso (`FLOOR` en `cambios.js`); entre el andén del aeropuerto y la terminal se cuentan 3 en total. Son estimaciones. Esos minutos, el paso al andar y lo que pesa cada incomodidad están en `tiempos.js` y cada persona puede cambiar el paso y los minutos de las estaciones en los ajustes (`tiempos-ventana.js`); se guardan en su móvil, así que el conector usa siempre los de por defecto. Con el paso cambiado, los viajes en bus los calcula `combine.js`, porque la EMT usa el suyo. `node scripts/trayectos.mjs` comprueba que no se propone salir a la calle si se puede cambiar dentro y que hay tiempo para cada cambio. `combine.js` también sustituye al planificador de la EMT si no da resultados.

## Licencia

© 2026-2027 Metropolista. El código es software libre con la licencia [GNU AGPL, versión 3](LICENSE) (`AGPL-3.0-only`). No incluye:

- El nombre «Metropolista» ni el logo (`icon*.svg`, `apple-touch-icon.png` y el de la cabecera): todos los derechos reservados. Una versión derivada necesita otro nombre y otro logo.
- Los datos de `horarios/` y `network.js`: de Metrovalencia (FGV) y, los de la EMT, del Ajuntament de València – Dades Obertes (CC BY 4.0).
- `accesos.json` y `salidas.json`: sacados de OpenStreetMap, © sus colaboradores, con licencia [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
- `vendor/`: MapLibre GL JS (BSD de 3 cláusulas) y Righteous (SIL OFL 1.1), cada uno con su licencia al lado.

Lo mismo, explicado para quien usa la app, en `licencia.html`. Si se añade una fuente, una librería o una letra, apúntala en los dos sitios.
