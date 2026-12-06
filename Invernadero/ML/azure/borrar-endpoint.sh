#!/usr/bin/env bash
# Borra el endpoint invernadero-prediccion de Azure ML (deja de cobrar por hora).
# El modelo registrado no cuesta y se conserva; ./desplegar-endpoint.sh lo vuelve a publicar.
#
# Uso:
#   ./borrar-endpoint.sh          # borra el endpoint (pide confirmación)
#   ./borrar-endpoint.sh --api    # además quita AzureMl__ScoringUri y AzureMl__Key de api-invernadero-kevin
#
# Aunque se dejen los app settings, la API usa el modelo local cuando el endpoint no responde; quitarlos
# evita el intento fallido en cada predicción.
set -euo pipefail

GRUPO="${GRUPO:-RG-Invernadero}"
WORKSPACE="${WORKSPACE:-ml-invernadero}"
ENDPOINT="invernadero-prediccion"
API="${API:-api-invernadero-kevin}"

if ! az ml online-endpoint show -n "$ENDPOINT" -g "$GRUPO" -w "$WORKSPACE" -o none 2>/dev/null; then
  echo "El endpoint $ENDPOINT no existe (ya está borrado)."
else
  read -r -p "¿Borrar el endpoint $ENDPOINT de $WORKSPACE? [s/N] " respuesta
  [[ "$respuesta" =~ ^[sS]$ ]] || { echo "Cancelado."; exit 1; }
  az ml online-endpoint delete -n "$ENDPOINT" -g "$GRUPO" -w "$WORKSPACE" --yes
  echo "Endpoint borrado."
fi

if [[ "${1:-}" == "--api" ]]; then
  az webapp config appsettings delete -g "$GRUPO" -n "$API" --setting-names AzureMl__ScoringUri AzureMl__Key -o none
  echo "App settings AzureMl__* quitados de $API: la API usa el modelo local (\"motor\": \"local\")."
fi
