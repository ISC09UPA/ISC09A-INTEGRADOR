#!/usr/bin/env bash
# Vuelve a publicar el endpoint invernadero-prediccion de Azure ML con la VM más barata.
#
# Uso (desde cualquier carpeta, con `az login` hecho y la extensión ml):
#   ./desplegar-endpoint.sh          # publica el endpoint
#   ./desplegar-endpoint.sh --api    # además pone AzureMl__ScoringUri y AzureMl__Key en api-invernadero-kevin
#
# COBRA POR HORA mientras exista (aunque nadie lo llame): bórralo con ./borrar-endpoint.sh al terminar.
# Sin endpoint la API usa el mismo modelo en ONNX y la app no nota la diferencia (solo "motor": "local").
#
# Otra VM:  INSTANCIA=Standard_F2s_v2 ./desplegar-endpoint.sh
# Standard_DS1_v2 (1 vCPU, 3.5 GB) es la más barata que aceptan los endpoints administrados; si se queda sin
# memoria o no hay cuota, Standard_F2s_v2 y luego Standard_DS2_v2 (la del despliegue original).
set -euo pipefail

GRUPO="${GRUPO:-RG-Invernadero}"
WORKSPACE="${WORKSPACE:-ml-invernadero}"
ENDPOINT="invernadero-prediccion"
DESPLIEGUE="azul"
MODELO="invernadero-prediccion"
INSTANCIA="${INSTANCIA:-Standard_DS1_v2}"
API="${API:-api-invernadero-kevin}"

configurar_api=0
[[ "${1:-}" == "--api" ]] && configurar_api=1

cd "$(dirname "$0")/.."   # Invernadero/ML: deployment.yml usa code: ../
ml=(-g "$GRUPO" -w "$WORKSPACE")

echo "== Modelo $MODELO"
if az ml model show -n "$MODELO" --label latest "${ml[@]}" -o none 2>/dev/null; then
  echo "   ya está registrado (se usa @latest)"
else
  az ml model create -n "$MODELO" --path modelos --type custom_model \
    --description "Crecimiento a 7 dias, proximo riego y umbral sugerido" "${ml[@]}" -o none
fi

echo "== Endpoint $ENDPOINT"
if az ml online-endpoint show -n "$ENDPOINT" "${ml[@]}" -o none 2>/dev/null; then
  echo "   ya existe"
else
  az ml online-endpoint create -f azure/endpoint.yml "${ml[@]}" -o none
fi

echo "== Despliegue $DESPLIEGUE en $INSTANCIA (tarda varios minutos)"
if az ml online-deployment show -n "$DESPLIEGUE" -e "$ENDPOINT" "${ml[@]}" -o none 2>/dev/null; then
  az ml online-deployment update -f azure/deployment.yml --set instance_type="$INSTANCIA" "${ml[@]}" -o none
else
  az ml online-deployment create -f azure/deployment.yml --set instance_type="$INSTANCIA" --all-traffic "${ml[@]}" -o none
fi
az ml online-endpoint update -n "$ENDPOINT" --traffic "$DESPLIEGUE=100" "${ml[@]}" -o none

echo "== Prueba"
az ml online-endpoint invoke -n "$ENDPOINT" --request-file azure/ejemplo-peticion.json "${ml[@]}" \
  | python3 -c '
import json, sys
r = json.load(sys.stdin)
r = json.loads(r) if isinstance(r, str) else r  # según la versión, la respuesta llega como texto
print("   error:", r["error"]) if "error" in r else print("   ok:", r["horasHastaProximoRiego"], "h hasta el próximo riego")'

uri=$(az ml online-endpoint show -n "$ENDPOINT" "${ml[@]}" --query scoring_uri -o tsv)
echo "   scoring_uri: $uri"

if [[ $configurar_api -eq 1 ]]; then
  echo "== App settings de $API (la llave no se muestra)"
  llave=$(az ml online-endpoint get-credentials -n "$ENDPOINT" "${ml[@]}" --query primaryKey -o tsv)
  az webapp config appsettings set -g "$GRUPO" -n "$API" -o none \
    --settings "AzureMl__ScoringUri=$uri" "AzureMl__Key=$llave"
  unset llave
  echo "   listo: la API usa el endpoint (\"motor\": \"endpoint\")"
else
  echo "Para que la API lo use:  $0 --api   (o pon AzureMl__ScoringUri y AzureMl__Key en $API)"
fi
