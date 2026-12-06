"""Prepara el respaldo sin tocar Codigos_raps/.env ni mostrar claves."""
import argparse
import ipaddress
import secrets
from pathlib import Path
from configuracion import leer_env, guardar_env

BASE = Path(__file__).resolve().parent


class ErrorPreparacion(ValueError):
    pass


def preparar(ip, origen, carpeta=BASE):
    try:
        direccion = ipaddress.ip_address(ip)
    except ValueError:
        raise ErrorPreparacion("La IP de la laptop no tiene un formato válido.") from None
    if direccion.version != 4 or not direccion.is_private or direccion.is_loopback:
        raise ErrorPreparacion('Usa la IPv4 privada real de la laptop en la red de pruebas, no 127.0.0.1.')
    datos = leer_env(origen)
    requeridos = ('API_URL', 'DEVICE_ID', 'DEVICE_KEY', 'SERVICEBUS_CONNECTION_STRING',
                  'SERVICEBUS_COMMANDS_CONNECTION_STRING')
    if any(not datos.get(nombre) for nombre in requeridos):
        raise ErrorPreparacion('Falta el .env configurado del alimentador. No se imprimen ni se inventan claves.')
    if not datos['API_URL'].startswith('https://'):
        raise ErrorPreparacion('API_URL debe usar el backend HTTPS publicado.')
    laptop = carpeta / '.env'
    raspberry = carpeta.parent / 'Codigos_raps' / '.env.los-temerarios'
    if laptop.exists() or raspberry.exists():
        raise ErrorPreparacion('Ya hay configuración de respaldo; se conservó. Edita solo la IP si cambió la red.')
    token = secrets.token_urlsafe(32)
    guardar_env(laptop, {**{k: datos[k] for k in ('API_URL', 'DEVICE_ID', 'DEVICE_KEY')},
        'CAMERA_TOKEN': token, 'CAMERA_INDEX': '0', 'CAMERA_HOST': '0.0.0.0', 'CAMERA_PORT': '8787'})
    guardar_env(raspberry, {**datos, 'CAMERA_SOURCE': 'LAPTOP',
        'CAMERA_LAPTOP_URL': f'http://{direccion}:8787', 'CAMERA_TOKEN': token,
        'ENABLE_DISPENSER': 'false'})
    return laptop, raspberry


def main():
    parser = argparse.ArgumentParser(description='Preparar respaldo con cámara de laptop')
    parser.add_argument('--ip-laptop', required=True, help='IPv4 privada de la laptop en la red de pruebas')
    parser.add_argument('--origen', type=Path, default=BASE.parent / 'Codigos_raps' / '.env',
                        help='Archivo privado del alimentador ya configurado')
    args = parser.parse_args()
    try:
        preparar(args.ip_laptop, args.origen)
    except ErrorPreparacion as error:
        print(str(error))
        return 1
    except OSError:
        print('No se preparó el respaldo. Revisa la ruta, permisos y archivos existentes.')
        return 1
    print('Listos: RespaldoLaptop/.env y Codigos_raps/.env.los-temerarios.')
    print('El .env original se conservó. El motor del respaldo está deshabilitado.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
