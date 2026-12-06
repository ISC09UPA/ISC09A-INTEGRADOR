# Registrar el modelo y publicar el endpoint en Azure ML

Workspace: **`ml-invernadero`** · Grupo de recursos: **`rg-invernadero`** · Suscripción: Azure for Students

> **Cuándo hacer esto:** un endpoint administrado **cobra por hora mientras exista**, aunque nadie
> lo llame. **No hace falta para que la app prediga**: sin endpoint la API corre el mismo modelo
> en ONNX (`"motor": "local"`, ver `../README.md`). Publícalo solo si quieres mostrarlo en Azure,
> y bórralo al terminar.

## Atajo: los scripts

```bash
cd Invernadero/ML/azure
./desplegar-endpoint.sh --api   # registra si falta, publica en Standard_DS1_v2 (la VM más barata),
                                # prueba y pone AzureMl__ScoringUri/AzureMl__Key en la API sin mostrar la llave
./borrar-endpoint.sh --api      # lo borra y quita esos app settings (la API vuelve al modelo local)
```

Otra VM: `INSTANCIA=Standard_F2s_v2 ./desplegar-endpoint.sh`. Los pasos a mano siguen abajo.

## 0. Antes de empezar

```bash
az login
az account set --subscription e443b793-5077-45ef-b658-ff758ebbe189
az extension add --name ml --upgrade
az configure --defaults group=rg-invernadero workspace=ml-invernadero
```

Si el modelo se reentrenó, correr primero `python3 entrenar.py` desde `Invernadero/ML/` para que
`modelos/modelo_invernadero.joblib` esté al día.

## 1. Registrar el modelo

```bash
cd Invernadero/ML
az ml model create \
  --name invernadero-prediccion \
  --path modelos \
  --type custom_model \
  --description "Crecimiento a 7 dias, proximo riego y umbral sugerido"
```

Cada `az ml model create` crea una versión nueva; `deployment.yml` apunta a `@latest`.

## 2. Crear el endpoint (una sola vez)

```bash
az ml online-endpoint create -f azure/endpoint.yml
```

## 3. Publicar el despliegue

```bash
az ml online-deployment create -f azure/deployment.yml --all-traffic
```

Tarda varios minutos porque construye el contenedor con `conda.yaml`. Si falla:

```bash
az ml online-deployment get-logs --name azul --endpoint-name invernadero-prediccion
```

**Error de cuota.** Azure for Students normalmente **no trae cuota de cómputo para endpoints
administrados**. Si sale `SubscriptionNotRegistered` o un error de cuota en `Standard_DS2_v2`:

1. Revisar qué tamaños hay disponibles: `az ml compute list-usage`.
2. Pedir aumento de cuota desde el portal (Azure ML Studio → Quota), que tarda en aprobarse.
3. Si no se aprueba a tiempo: dejar el endpoint fuera y que la API use el modelo directamente
   (`predecir.py`). La predicción es la misma; lo único que falta es que viva en Azure. Esto hay
   que documentarlo en la presentación.

## 4. Probar el endpoint

```bash
az ml online-endpoint invoke \
  --name invernadero-prediccion \
  --request-file azure/ejemplo-peticion.json
```

## 5. Conectarlo con la API de Telemetría

La llave **no va al repositorio, a la app ni a la terminal**: `./desplegar-endpoint.sh --api` la lee
y la guarda directo como app setting de `api-invernadero-kevin` (`AzureMl__ScoringUri` y
`AzureMl__Key`).

La API llama al endpoint con `Authorization: Bearer <llave>` y el cuerpo del modo `historial`
(lecturas, riegos y mediciones de la base). Si el endpoint no responde (borrado, apagado, 5xx,
llave vieja), usa el modelo local y la respuesta dice `"motor": "local"`.

## 6. Borrar el endpoint después de la demo

```bash
./borrar-endpoint.sh --api
```

El modelo registrado no cuesta nada, así que ese se puede dejar.
