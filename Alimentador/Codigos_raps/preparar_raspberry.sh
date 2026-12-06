#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
case "$(uname -m)" in
  aarch64|armv7l) ;;
  *) echo 'Este instalador es para Raspberry Pi OS, no para la laptop.'; exit 1 ;;
esac
command -v apt-get >/dev/null || { echo 'Se necesita Raspberry Pi OS con apt.'; exit 1; }
sudo apt-get update
sudo apt-get install -y python3-venv python3-gpiozero python3-lgpio python3-picamera2
python3 -m venv --system-site-packages .venv
.venv/bin/python -m pip install -r requirements.txt
if [ ! -f .env ]; then
  echo 'Falta .env: copia la configuración privada del alimentador antes de iniciar.'
  exit 1
fi
chmod 600 .env
.venv/bin/python -m unittest discover -p 'test_*.py' -q
echo 'Software instalado y comprobado. Para iniciar: .venv/bin/python alimentador_inteligente.py'
echo 'El motor sigue deshabilitado mientras ENABLE_DISPENSER=false.'
