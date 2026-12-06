"""Crea la configuración local sin mostrar claves y sin reemplazar un .env existente."""
from pathlib import Path
import os
import secrets

root = Path(__file__).resolve().parent
text = (root / '.env.example').read_text()
for name in ('Jwt__Key', 'Device__Key'):
    text = text.replace(name + '=\n', name + '=' + secrets.token_urlsafe(48) + '\n')
try:
    fd = os.open(root / '.env', os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
except FileExistsError:
    print('Ya existe .env; se conservó sin cambios.')
else:
    with os.fdopen(fd, 'w') as stream: stream.write(text)
    print('.env creado. Configura Azure SQL y los servicios de Azure en ese archivo privado.')
