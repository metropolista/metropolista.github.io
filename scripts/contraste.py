"""Ejecuta una comprobación diaria y distingue una fuente caída de un cambio de verdad.

Uso: python3 scripts/contraste.py NOMBRE orden...
La orden termina con 0 si ha podido contrastar, con DOWN si la fuente no responde, con RECENT si aún no tocaba y con otro número si hay algo que revisar.
Una caída solo es un error, y GitHub manda un correo, si la fuente lleva LIMIT días sin contrastarse. Antes queda como aviso
en la ejecución. La fecha del último contraste de cada una está en contraste.json.
"""
import datetime, json, pathlib, subprocess, sys

DOWN = 75
RECENT = 76  # no hacía falta contrastarla todavía
LIMIT = 5  # deja margen para arreglarlo antes de una semana
FILE = pathlib.Path(__file__).with_name('contraste.json')


def dates():
    return json.loads(FILE.read_text('utf-8')) if FILE.exists() else {}


def last(name):
    """Día del último contraste de una fuente."""
    return datetime.date.fromisoformat(dates().get(name, '2000-01-01'))


def main():
    name, *command = sys.argv[1:]
    code = subprocess.run(command).returncode
    if code == RECENT:
        return 0
    seen = dates()
    today = datetime.date.today()
    age = (today - last(name)).days
    if code == 0:
        if age >= 2:  # cada dos días, para no publicar a diario
            seen[name] = str(today)
            FILE.write_text(json.dumps(seen, indent=1, sort_keys=True) + '\n', 'utf-8')
    elif code == DOWN:
        late = age >= LIMIT
        print(f'::{"error" if late else "warning"}::{name}: la fuente no responde. Último contraste: {seen.get(name, "ninguno")}', flush=True)
        return int(late)
    return code


if __name__ == '__main__':
    sys.exit(main())
