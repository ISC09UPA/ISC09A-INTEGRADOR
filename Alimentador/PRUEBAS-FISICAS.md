# Pruebas del alimentador

La cámara de la Raspberry mirará las imágenes de mascotas que muestres en el celular. El sensor IR inicia la identificación. Las razas se muestran como **perro**; las otras opciones son **gato** y **conejo**.

## Antes de encender

- Copia la configuración privada de `Codigos_raps/.env` junto al programa. No la subas a Git ni la compartas en capturas.
- Revisa `IR_PIN` y `IR_ACTIVE_LOW` según el sensor y el cableado real. Los pines son BCM, no el número físico del conector.
- Conserva `ENABLE_DISPENSER=false` durante las primeras pruebas. Así el programa no crea ni mueve el servo.
- Conecta la cámara CSI, IR y sensores del montaje. El ejemplo usa IR GPIO17, servo18, HX711 DT5/SCK6 y HC-SR04 TRIG23/ECHO24. La entrada ECHO requiere adaptar la señal a 3.3 V.

## Arrancar en Raspberry Pi OS

Desde la carpeta `Alimentador/Codigos_raps`:

```sh
bash preparar_raspberry.sh
.venv/bin/python alimentador_inteligente.py
```

El instalador solo prepara Python y comprueba el código; no inicia el alimentador. Para salir del programa usa Ctrl+C.

Abre la app en `https://alimentador-api-hzrtgt3jmnf64.azurewebsites.net`. Inicia sesión y vincula `alimentador-01` desde Alimentador. Solo puede estar vinculado a una cuenta a la vez.

## Qué comprobar

1. Sin presencia frente al IR, no debe iniciar un lote por sí solo.
2. Muestra una imagen del celular y activa el sensor. Debe tomar cuatro fotos sin reiniciar el lote aunque muevas el teléfono. La terminal indica cuánto tardó la captura; la meta es menos de 1.5 s, todavía por medir en el montaje.
3. Después de consultar Azure, debe aparecer perro, gato o conejo si coinciden al menos tres fotos y su confianza promedio alcanza el 90%. De lo contrario, debe indicar que no hay mascota confirmada. La espera de Azure se suma al tiempo de captura.
4. Comprueba los tres tipos, distintas distancias, reflejos y un fondo sin mascota. Apunta los errores para ajustar después con evidencia real.
5. Revisa el resultado y la foto en Reconocer. El botón Identificar con cámara debe pedir otra captura sin servir comida.
6. Aleja el teléfono y vuelve a acercarlo después de diez segundos. Debe permitir un nuevo ciclo. Mantenerlo enfrente no debe iniciar capturas continuamente.
7. Revisa que el historial indique prueba sin dispensar cuando el motor está deshabilitado; eso no acredita comida servida.

## Después de comprobar reconocimiento y sensores

Calibra la báscula con `.venv/bin/python alimentador_inteligente.py --calibrar` y ajusta las distancias de depósito lleno/vacío en el programa según el montaje. Verifica conexiones, alimentación y recorrido del servo antes de cambiar `ENABLE_DISPENSER=true`. Después reinicia y prueba primero un solo ciclo, comprobando el peso y el cierre de la compuerta.

Anota por prueba: mascota mostrada, resultado, confianza, tiempo de las cuatro fotos, espera de Azure y lo que ocurrió en el montaje. No se da por comprobada la parte física hasta hacer estas pruebas.
