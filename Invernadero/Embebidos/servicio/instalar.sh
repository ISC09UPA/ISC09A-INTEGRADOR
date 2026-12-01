#!/bin/bash
# Instala el servicio systemd "invernadero" para que main.py arranque solo al encender.
#
# Uso (en la Raspberry, dentro de Invernadero/Embebidos):
#   bash servicio/instalar.sh                 instala, habilita y arranca el servicio
#   bash servicio/instalar.sh --gpio-arranque además fija los relés APAGADOS desde que
#                                             prende la Pi (antes de que corra main.py)
#
# Después:
#   sudo systemctl status invernadero     estado
#   journalctl -u invernadero -f          ver lo que imprime main.py
#   sudo systemctl stop invernadero       detener (apaga bomba y relés)
#   sudo systemctl disable invernadero    que ya no arranque solo
set -euo pipefail

CARPETA="$(cd "$(dirname "$0")/.." && pwd)"
USUARIO="$(id -un)"
CONFIG_TXT=/boot/firmware/config.txt

cd "$CARPETA"
[ -x .venv/bin/python ] || { echo "Falta el venv: python3 -m venv --system-site-packages .venv && .venv/bin/pip install -r requirements.txt"; exit 1; }
[ -f .env ] || { echo "Falta .env con IOTHUB_DEVICE_CONNECTION_STRING (cp .env.example .env y pega la cadena)"; exit 1; }

sed -e "s|__USUARIO__|$USUARIO|g" -e "s|__CARPETA__|$CARPETA|g" servicio/invernadero.service \
  | sudo tee /etc/systemd/system/invernadero.service > /dev/null
sudo systemctl daemon-reload
sudo systemctl enable --now invernadero
echo ">> Servicio instalado y arrancado. Logs: journalctl -u invernadero -f"

if [ "${1:-}" = "--gpio-arranque" ]; then
  # Pines y polaridad salen de config.py para no prender un relé por error
  read -r PINES BAJO < <(.venv/bin/python -c "
import config
pines = [p for p in (config.PIN_RELE_BOMBA, config.PIN_RELE_VENTILADOR, getattr(config, 'PIN_RELE_LAMPARA', None)) if p is not None]
print(','.join(map(str, pines)), config.RELES_ACTIVOS_EN_BAJO)")
  # Activos en bajo: apagado = HIGH (dh). Activos en alto: apagado = LOW (dl)
  NIVEL=$([ "$BAJO" = "True" ] && echo dh || echo dl)
  LINEA="gpio=$PINES=op,$NIVEL"
  if grep -q "^gpio=$PINES=" "$CONFIG_TXT"; then
    sudo sed -i "s|^gpio=$PINES=.*|$LINEA|" "$CONFIG_TXT"
  else
    printf '\n# Invernadero: relés apagados desde el arranque\n%s\n' "$LINEA" | sudo tee -a "$CONFIG_TXT" > /dev/null
  fi
  echo ">> $CONFIG_TXT: $LINEA (relés apagados desde el arranque). Reinicia para aplicarlo: sudo reboot"
fi
