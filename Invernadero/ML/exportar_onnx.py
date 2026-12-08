#!/usr/bin/env python3
"""
Convierte modelos/modelo_invernadero.joblib (el mismo registrado en ml-invernadero como
invernadero-prediccion) a ONNX para que la API lo corra sin el endpoint de Azure ML.

Uso (desde Invernadero/ML, con las versiones de requirements.txt + skl2onnx y onnxruntime):
    pip install -r requirements.txt skl2onnx onnxruntime
    python3 exportar_onnx.py

Genera en modelos/onnx/:
- riego_horas.onnx, riego_agua_24h.onnx, crecimiento_altura.onnx, crecimiento_hojas.onnx
- modelo.json: variables de cada modelo, normalizadores y constantes (lo lee la API).
- paridad.json: historiales de prueba con la respuesta de score.py (joblib). La prueba
  PrediccionLocalTests de la API compara su resultado (ONNX + variables en C#) contra este archivo.

Falla si ONNX y joblib difieren en más de 1e-6 en alguna fila de entrenamiento.
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

import joblib
import numpy as np
import onnxruntime as ort
from skl2onnx import convert_sklearn
from skl2onnx.common.data_types import DoubleTensorType, FloatTensorType

import score
from entrenar import (cargar_lecturas, cargar_mediciones, cargar_riegos, variables_crecimiento,
                      variables_riego)
from predecir import UMBRAL_MAXIMO, UMBRAL_MINIMO

CARPETA = Path(__file__).parent
SALIDA = CARPETA / "modelos" / "onnx"
HUMEDAD_OBJETIVO = 60.0  # predecir.umbral_sugerido
# Ridge va en double (exacto). Los árboles van en float32: scikit-learn también convierte la entrada a float32
# para recorrerlos, así que solo cambia el redondeo al sumar las hojas.
TOLERANCIA = {"double": 1e-9, "float": 1e-3}


def tipo_entrada(modelo) -> str:
    return "double" if type(modelo).__name__ == "Pipeline" else "float"


def convertir(paquete: dict) -> None:
    SALIDA.mkdir(parents=True, exist_ok=True)
    for nombre, modelo in paquete["modelos"].items():
        columnas = paquete["variables"][nombre]
        tipo = DoubleTensorType if tipo_entrada(modelo) == "double" else FloatTensorType
        onx = convert_sklearn(modelo, initial_types=[("variables", tipo([None, len(columnas)]))],
                              target_opset={"": 17, "ai.onnx.ml": 3})
        (SALIDA / f"{nombre}.onnx").write_bytes(onx.SerializeToString())


def verificar(paquete: dict) -> None:
    """Predice con joblib y con ONNX todas las filas de entrenamiento: deben coincidir."""
    lecturas = cargar_lecturas(CARPETA / "datos" / "lecturas.csv")
    riegos = cargar_riegos(CARPETA / "datos" / "riegos.csv")
    mediciones = cargar_mediciones(CARPETA / "datos" / "mediciones.csv")
    tablas = {"riego": variables_riego(lecturas, riegos),
              "crecimiento": variables_crecimiento(lecturas, riegos, mediciones)}
    for nombre, modelo in paquete["modelos"].items():
        columnas = paquete["variables"][nombre]
        x = tablas["riego" if nombre.startswith("riego") else "crecimiento"][columnas].dropna().to_numpy(float)
        tipo = tipo_entrada(modelo)
        sesion = ort.InferenceSession(str(SALIDA / f"{nombre}.onnx"))
        onnx = sesion.run(None, {"variables": x if tipo == "double" else x.astype(np.float32)})[0].ravel()
        diferencia = float(np.max(np.abs(onnx - modelo.predict(x))))
        print(f"{nombre} ({tipo}): {len(x)} filas, diferencia máxima joblib vs ONNX = {diferencia:.2e}")
        if diferencia > TOLERANCIA[tipo]:
            raise SystemExit(f"{nombre}: ONNX no coincide con joblib ({diferencia})")


def _leer(nombre: str) -> list[dict]:
    with (CARPETA / "datos" / nombre).open(encoding="utf-8") as archivo:
        return list(csv.DictReader(archivo))


def paridad() -> list[dict]:
    """Historiales como los que arma la API (lecturas por hora) y lo que responde score.py."""
    lecturas = [{"tipo": f["tipo"], "valor": float(f["valor"]), "fechaHora": f["fechaHora"]}
                for f in _leer("lecturas.csv")]
    riegos = [{"fechaHoraInicio": f["fechaHoraInicio"], "volumenMl": float(f["volumenMl"])}
              for f in _leer("riegos.csv")]
    mediciones = [{"fecha": f["fecha"], "altura_cm": float(f["altura_cm"]), "hojas": float(f["hojas"])}
                  for f in _leer("mediciones.csv")]
    fechas = sorted({l["fechaHora"] for l in lecturas})

    casos = []
    # Termina en distintos momentos (otra hora del día, otra semana de crecimiento) y con huecos
    for nombre, fin, horas, hueco in [("ultimos_10_dias", len(fechas), 240, None),
                                      ("mitad_del_cultivo", len(fechas) // 2 + 7, 240, None),
                                      ("con_hueco_de_sensores", len(fechas) - 30, 240, (100, 104)),
                                      ("solo_8_dias", len(fechas) - 13, 192, None)]:
        ventana = fechas[max(0, fin - horas):fin]
        if hueco:
            ventana = ventana[:hueco[0]] + ventana[hueco[1]:]
        dentro = set(ventana)
        desde, hasta = ventana[0], ventana[-1]
        peticion = {
            "modo": "historial",
            "lecturas": [l for l in lecturas if l["fechaHora"] in dentro],
            "riegos": [r for r in riegos if desde <= r["fechaHoraInicio"] <= hasta],
            "mediciones": [m for m in mediciones if m["fecha"] <= hasta[:10]],
        }
        respuesta = score.run(peticion)
        if "error" in respuesta:
            raise SystemExit(f"{nombre}: {respuesta['error']}")
        casos.append({"nombre": nombre, "peticion": peticion, "respuesta": respuesta})
        print(f"paridad {nombre}: {respuesta['horasHastaProximoRiego']} h, "
              f"{respuesta['crecimientoEstimadoCm']} cm, umbral {respuesta['umbralSugeridoPct']}")
    return casos


def main() -> None:
    paquete = joblib.load(CARPETA / "modelos" / "modelo_invernadero.joblib")
    convertir(paquete)
    verificar(paquete)

    metadatos = {
        "version": paquete["version"],
        "entrenado": paquete["entrenado"],
        "horizonteCrecimientoDias": paquete.get("horizonte_crecimiento_dias", 7),
        "alturaMaximaCm": paquete.get("altura_maxima_cm", 45.0),
        "humedadMinima": paquete.get("humedad_minima", 35.0),
        "umbralMinimo": UMBRAL_MINIMO,
        "umbralMaximo": UMBRAL_MAXIMO,
        "humedadObjetivo": HUMEDAD_OBJETIVO,
        "variables": paquete["variables"],
        "normalizadores": paquete.get("normalizadores", {}),
        "tiposEntrada": {nombre: tipo_entrada(m) for nombre, m in paquete["modelos"].items()},
    }
    (SALIDA / "modelo.json").write_text(json.dumps(metadatos, indent=2, ensure_ascii=False) + "\n",
                                        encoding="utf-8")

    score.init()
    (SALIDA / "paridad.json").write_text(json.dumps(paridad(), ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Listo: {SALIDA}")


if __name__ == "__main__":
    main()
