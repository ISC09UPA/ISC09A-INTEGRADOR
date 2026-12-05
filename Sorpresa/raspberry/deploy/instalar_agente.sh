#!/usr/bin/env bash
# Instala device_agent como servicio en la Raspberry Pi.
# Uso (en la Pi, dentro de ~/Desktop/raspberry):  bash deploy/instalar_agente.sh
set -euo pipefail
cd "$(dirname "$0")/.."

# 1) Revisar .env: claves obligatorias completas; los <...> opcionales se comentan.
if [ ! -f .env ]; then echo "Falta .env (copia .env.example y complétalo)"; exit 1; fi
# Solo son obligatorias la conexión y la identidad del locker; el resto tiene valores por defecto.
for clave in SERVICE_BUS_CONNECTION_STRING COMMANDS_QUEUE EVENTS_QUEUE LOCKER_CODE SIMULATION_MODE; do
  if ! grep -qE "^${clave}=[^<[:space:]]" .env; then echo "Falta ${clave} en .env"; exit 1; fi
done
if grep -nE '^[A-Z_]+=<' .env; then
  echo "AVISO: las líneas anteriores siguen con <...>; se comentan para usar el valor por defecto."
  sed -i -E 's/^([A-Z_]+=<.*)$/# \1/' .env
fi

# Reloj: sin NTP la Pi no puede medir la antigüedad de los comandos.
if command -v timedatectl >/dev/null && [ "$(timedatectl show -p NTPSynchronized --value 2>/dev/null)" = "no" ]; then
  echo "AVISO: el reloj no está sincronizado. Ejecuta: sudo timedatectl set-ntp true"
fi
grep -q '^SIMULATION_MODE=false' .env || echo "AVISO: SIMULATION_MODE no es false; no se accionará hardware."

# 2) No debe haber otro programa usando el GPIO.
if pgrep -af 'Locker.py|PruebaTODO.py' ; then echo "Cierra los programas anteriores antes de instalar"; exit 1; fi

# 3) Entorno virtual con acceso a RPi.GPIO/gpiozero/lgpio del sistema.
python3 -m venv --system-site-packages .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt

# 4) Pruebas unitarias antes de activar el servicio.
.venv/bin/python -m unittest discover -s pruebas

# 5) Servicio systemd.
USUARIO_SERVICIO="${SUDO_USER:-$(id -un)}"
CARPETA="$(pwd)"
sed -e "s|__USUARIO__|${USUARIO_SERVICIO}|g" -e "s|__CARPETA__|${CARPETA}|g"   deploy/locker-agent.service | sudo tee /etc/systemd/system/locker-agent.service > /dev/null
echo "Servicio para el usuario ${USUARIO_SERVICIO} en ${CARPETA}"
sudo systemctl daemon-reload
sudo systemctl enable --now locker-agent
sleep 3
systemctl --no-pager status locker-agent | head -15
echo "Logs en vivo: journalctl -u locker-agent -f"
