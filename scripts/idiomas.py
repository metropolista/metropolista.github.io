"""Comprueba que todos los textos de la app están en valenciano (idioma-ca.js) y en inglés (idioma-en.js).

Mira los tr`...` del código y los textos y etiquetas de los HTML. Falla si falta alguno, si sobra o si no cuadran los huecos {}.
"""
import html.parser, json, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
WORDS = re.compile(r'[^\W\d_]{2}')


def from_code(text):
    """Clave de cada tr`...`: el texto con {} en lugar de cada ${...}."""
    for m in re.finditer(r'(?<![\w$])tr`', text):
        key, i = '', m.end()
        while text[i] != '`':
            if text.startswith('${', i):
                i, key = skip(text, i + 2), key + '{}'
            else:
                key, i = key + text[i], i + 1
        yield key


def skip(text, i):
    """Final de un ${...}, con sus llaves, comillas y plantillas de dentro."""
    while text[i] != '}':
        if text[i] in '\'"':
            i = text.index(text[i], i + 1)
        elif text[i] == '`':
            i += 1
            while text[i] != '`':
                i = skip(text, i + 2) if text.startswith('${', i) else i + 1
        elif text[i] == '{':
            i = skip(text, i + 1) - 1
        i += 1
    return i + 1


class Page(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.keys, self.tag = set(), ''

    def handle_starttag(self, tag, attrs):
        self.tag = tag
        self.keys |= {v for k, v in attrs if k in ('placeholder', 'aria-label', 'title')}

    def handle_endtag(self, tag):
        self.tag = ''

    def handle_data(self, data):
        if self.tag not in ('script', 'style'):
            self.keys.add(' '.join(data.split()))


SAME = {'Metropolista', 'CartoCiudad', 'OpenFreeMap', 'OpenMapTiles', 'OpenStreetMap', ', ©', 'github.com/metropolista/metropolista.github.io', 'Ajuntament de València – Dades Obertes', 'CC BY 4.0', 'scne.es', 'Metrovalencia',
        ', © Ferrocarrils de la Generalitat Valenciana.', 'EMT València', 'Photon', 'ODbL', 'MapLibre GL JS,', 'Montserrat Alternates,', 'SIL Open Font License 1.1',
        'Abriendo…'}  # esta, de privado.html, que no es de la app
used = set()
for f in ROOT.glob('*.js'):
    used |= set(from_code(f.read_text('utf-8')))
for f in ROOT.glob('*.html'):
    page = Page()
    page.feed(f.read_text('utf-8'))
    used |= {k for k in page.keys if WORDS.search(k)} - SAME

bad = 0
for lang in ('ca', 'en'):
    texts = json.loads(re.search(r'texts = (\{.*\});', (ROOT / f'idioma-{lang}.js').read_text('utf-8'), re.S)[1])
    holes = [k for k in used & texts.keys() if k.count('{}') != len(re.findall(r'\{\d*\}', texts[k]))]
    for what, keys in (('Falta', used - texts.keys()), ('Sobra', texts.keys() - used), ('Huecos distintos', holes)):
        for k in sorted(keys):
            print(f'{lang}: {what}: {json.dumps(k, ensure_ascii=False)}')
            bad += 1
print(len(used), 'textos,', bad, 'problemas')
sys.exit(bool(bad))
