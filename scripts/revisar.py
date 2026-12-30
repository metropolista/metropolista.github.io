#!/usr/bin/env python3
"""Frena una publicación si lleva claves o datos personales. El repositorio es público: lo que se sube, se ve.

  python3 scripts/revisar.py                     todo el historial
  python3 scripts/revisar.py main --not --remotes=origin   solo lo que falta por subir (lo usa .githooks/pre-push)

Mira cada versión de cada archivo, los mensajes y los autores, no solo el resultado final:
una clave borrada en el siguiente cambio sigue publicada. Nunca enseña el dato entero.
"""
import hashlib
import re
import subprocess
import sys

KEYS = {
    'clave de Anthropic u OpenAI': r'\bsk-[A-Za-z0-9_-]{20,}',
    'clave de GitHub': r'\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})',
    'clave de Google': r'\bAIza[A-Za-z0-9_-]{35}|\bya29\.[A-Za-z0-9_-]{30,}|\bGOCSPX-[A-Za-z0-9_-]{20,}',
    'clave de AWS': r'\b(?:AKIA|ASIA)[A-Z0-9]{16}\b',
    'clave de Vercel': r'\bvc[a-z]_[A-Za-z0-9]{20,}',
    'clave de Slack, Stripe, npm u otro servicio': r'\b(?:xox[abeprs]-[A-Za-z0-9-]{10,}|[sr]k_(?:live|test)_[A-Za-z0-9]{16,}|npm_[A-Za-z0-9]{30,}|hf_[A-Za-z0-9]{30,}|glpat-[A-Za-z0-9_-]{20,})',
    'clave privada': r'-----BEGIN [A-Z ]*PRIVATE KEY',
    'sesión o permiso (JWT)': r'\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}',
    'usuario y contraseña en una dirección': r'\bhttps?://[^\s/:@\'"`<>${}]+:[^\s/@\'"`<>${}]+@[\w.-]+',
    'contraseña o clave escrita en el código': r'(?i)(?:password|passwd|contrase[nñ]a|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)["\']?\s*[:=]\s*["\'][^"\'\s${}]{8,}["\']',
}
PERSONAL = {
    'correo electrónico': r'\b[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,}\b',
    'teléfono': r'(?<![\w.,/-])(?:\+34[ .-]?)?[67]\d{2}(?:[ .-]?\d{3}){2}(?![\w.,/-])|\+\d{2}[ .-]?\d{2,3}(?:[ .-]?\d{2,4}){2,3}\b',
    'cuenta bancaria': r'\bES\d{2}(?: ?\d{4}){5}\b',
    'carpeta de un ordenador personal': r'(?:/Users/|/home/(?!user\b)|[A-Z]:\\+Users\\+)[A-Za-z][\w.-]+',
}
# Nombres que no deben volver a salir, por su huella: escritos aquí se verían.
NAMES = {'8012140ad0a06711145c', '5c5a77735b719c8ec2ea', '1d4a1626b2a70f231973'}
DNI = re.compile(r'\b(?:\d{8}|[XYZ]\d{7})[A-Z]\b')
PUBLIC_MAIL = re.compile(r'(?:^|[.+-])no-?reply@|@users\.noreply\.github\.com$|@example\.(?:com|org)$')
FILES = re.compile(r'(?:^|/)(?:\.env(?:\.(?!example$).*)?|\.npmrc|\.netrc|id_(?:rsa|ed25519|ecdsa)|credentials.*\.json|\.claude/.*|.*\.(?:pem|p12|pfx|key|keystore|jks))$')
DATA = re.compile(r'^(?:horarios/|vendor/|network\.js$)')  # datos oficiales y MapLibre: solo se buscan claves
KEYS = {k: re.compile(v) for k, v in KEYS.items()}
PERSONAL = {k: re.compile(v) for k, v in PERSONAL.items()}


def git(*args, **kw):
    return subprocess.run(['git', *args], check=True, stdout=subprocess.PIPE, **kw).stdout


def is_dni(text):
    n = text[:-1].replace('X', '0').replace('Y', '1').replace('Z', '2')
    return 'TRWAGMYFPDXBNJZSQVHLCKE'[int(n) % 23] == text[-1]


def look(text, personal=True):
    """Devuelve (qué es, línea) de cada hallazgo."""
    for what, rx in {**KEYS, **(PERSONAL if personal else {})}.items():
        for m in rx.finditer(text):
            if what == 'correo electrónico' and PUBLIC_MAIL.search(m[0]):
                continue
            yield what, text.count('\n', 0, m.start()) + 1
    if personal:
        for m in re.finditer(r'[A-Za-z0-9]{6,}', text):
            if hashlib.sha256(m[0].lower().encode()).hexdigest()[:20] in NAMES:
                yield 'nombre o usuario personal', text.count('\n', 0, m.start()) + 1
        for m in DNI.finditer(text):
            if is_dni(m[0]):
                yield 'DNI o NIE', text.count('\n', 0, m.start()) + 1


def blobs(rev):
    """Cada archivo distinto de los cambios, con su ruta."""
    listed = [l.partition(' ') for l in git('rev-list', '--objects', *rev).decode().splitlines()]
    paths = {sha: path for sha, _, path in listed if path}
    if not paths:
        return
    out = git('cat-file', '--batch', input='\n'.join(paths).encode())
    at = 0
    while at < len(out):
        end = out.index(b'\n', at)
        sha, kind, size = out[at:end].decode().split()
        at = end + 1 + int(size) + 1
        if kind == 'blob':
            yield paths[sha], out[end + 1:at - 1]


def review(rev):
    found = set()
    for path, body in blobs(rev):
        if FILES.search(path):
            found.add(f'{path}: este tipo de archivo no se publica')
        if b'\0' in body[:8000]:  # no es texto
            if b'eXIf' in body or b'Exif\0\0' in body:
                found.add(f'{path}: la imagen lleva datos de la cámara, quizá la ubicación')
            continue
        for what, line in look(body.decode('utf-8', 'replace'), not DATA.search(path)):
            found.add(f'{path}:{line}: {what}')
    for entry in git('log', '--format=%h%x00%ae%x00%ce%x00%B%x01', *rev).decode('utf-8', 'replace').split('\x01'):
        if not entry.strip():
            continue
        commit, author, committer, message = entry.strip().split('\0')
        if not all(PUBLIC_MAIL.search(m) or m == 'noreply@github.com' for m in (author, committer)):
            found.add(f'cambio {commit}: el autor lleva un correo personal')
        for what, _ in look(message):
            found.add(f'mensaje del cambio {commit}: {what}')
    return sorted(found)


if __name__ == '__main__':
    problems = review(sys.argv[1:] or ['--all'])
    if problems:
        print('NO SE PUBLICA. Hay claves o datos personales:', *problems, sep='\n  ')
        print('Quítalo también del historial que falta por subir. Si era una clave y ya se subió, anúlala.')
        sys.exit(1)
    print('Sin claves ni datos personales.')
