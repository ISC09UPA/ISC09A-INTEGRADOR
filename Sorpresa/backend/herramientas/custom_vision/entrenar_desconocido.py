"""Agrega la etiqueta "Desconocido" al proyecto de Custom Vision, sube imágenes de rostros
que NO son usuarios del sistema, entrena una iteración nueva y (opcional) la publica.

Las credenciales NUNCA van en el código ni en git. Se leen de variables de entorno o de
un archivo local fuera del repositorio (por defecto %USERPROFILE%\\.lockersmart\\customvision.env):

    CUSTOMVISION_TRAINING_ENDPOINT=https://<recurso>.cognitiveservices.azure.com/
    CUSTOMVISION_TRAINING_KEY=<clave de entrenamiento>
    CUSTOMVISION_PROJECT_ID=<id del proyecto>
    # Opcional, para publicar la iteración y que la API la use:
    CUSTOMVISION_PUBLISH_NAME=<nombre publicado que usa el backend>
    CUSTOMVISION_PREDICTION_RESOURCE_ID=/subscriptions/.../providers/Microsoft.CognitiveServices/accounts/<recurso-prediccion>

Uso:
    python entrenar_desconocido.py <carpeta-imagenes> [--etiqueta Desconocido] [--solo-revisar] [--publicar]
"""
import argparse
import base64
import json
import os
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

API = "customvision/v3.3/training"
EXTENSIONES = {".jpg", ".jpeg", ".png", ".bmp"}
LOTE = 64            # máximo de imágenes por llamada
MINIMO_POR_ETIQUETA = 5


def cargar_config():
    archivo = pathlib.Path(os.environ.get(
        "CUSTOMVISION_ENV_FILE", pathlib.Path.home() / ".lockersmart" / "customvision.env"))
    valores = {}
    if archivo.exists():
        for linea in archivo.read_text(encoding="utf-8-sig").splitlines():
            linea = linea.strip()
            if linea and not linea.startswith("#") and "=" in linea:
                k, v = linea.split("=", 1)
                valores[k.strip()] = v.strip().strip('"')
    valores.update({k: v for k, v in os.environ.items() if k.startswith("CUSTOMVISION_")})
    faltan = [k for k in ("CUSTOMVISION_TRAINING_ENDPOINT", "CUSTOMVISION_TRAINING_KEY",
                          "CUSTOMVISION_PROJECT_ID") if not valores.get(k)]
    if faltan:
        sys.exit(f"Faltan {', '.join(faltan)} (variables de entorno o {archivo}).")
    return valores


class Cliente:
    def __init__(self, cfg):
        self.base = cfg["CUSTOMVISION_TRAINING_ENDPOINT"].rstrip("/") + "/" + API
        self.clave = cfg["CUSTOMVISION_TRAINING_KEY"]
        self.proyecto = cfg["CUSTOMVISION_PROJECT_ID"]

    def pedir(self, metodo, ruta, consulta=None, cuerpo=None):
        url = f"{self.base}/projects/{self.proyecto}{ruta}"
        if consulta:
            url += "?" + urllib.parse.urlencode(consulta)
        datos = json.dumps(cuerpo).encode() if cuerpo is not None else None
        req = urllib.request.Request(url, data=datos, method=metodo, headers={
            "Training-Key": self.clave, "Content-Type": "application/json"})
        for intento in range(4):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    texto = r.read().decode()
                    return json.loads(texto) if texto else None
            except urllib.error.HTTPError as e:
                detalle = e.read().decode(errors="replace")
                if e.code == 429 and intento < 3:      # límite de solicitudes
                    time.sleep(2 ** intento)
                    continue
                sys.exit(f"Error {e.code} en {metodo} {ruta}: {detalle[:400]}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("carpeta")
    ap.add_argument("--etiqueta", default="Desconocido")
    ap.add_argument("--solo-revisar", action="store_true", help="muestra el estado y no cambia nada")
    ap.add_argument("--publicar", action="store_true")
    args = ap.parse_args()

    cfg = cargar_config()
    cv = Cliente(cfg)
    proyecto = cv.pedir("GET", "")
    print(f"Proyecto: {proyecto['name']}  tipo={proyecto['settings'].get('classificationType')}")

    etiquetas = cv.pedir("GET", "/tags")
    for t in etiquetas:
        print(f"  etiqueta {t['name']!r}: {t['imageCount']} imágenes")
    imagenes = sorted(p for p in pathlib.Path(args.carpeta).iterdir() if p.suffix.lower() in EXTENSIONES)
    print(f"Imágenes para {args.etiqueta!r}: {len(imagenes)}")
    if len(imagenes) < MINIMO_POR_ETIQUETA:
        sys.exit(f"Se necesitan al menos {MINIMO_POR_ETIQUETA} imágenes.")
    if args.solo_revisar:
        return

    etiqueta = next((t for t in etiquetas if t["name"].lower() == args.etiqueta.lower()), None)
    if etiqueta is None:
        etiqueta = cv.pedir("POST", "/tags", {"name": args.etiqueta, "type": "Regular",
                                             "description": "Rostros que no son usuarios registrados"})
        print(f"Etiqueta creada: {etiqueta['name']} ({etiqueta['id']})")

    subidas = duplicadas = 0
    for i in range(0, len(imagenes), LOTE):
        lote = imagenes[i:i + LOTE]
        r = cv.pedir("POST", "/images/files", cuerpo={
            "tagIds": [etiqueta["id"]],
            "images": [{"name": p.name, "contents": base64.b64encode(p.read_bytes()).decode()} for p in lote],
        })
        for img in r.get("images", []):
            if img["status"] == "OK":
                subidas += 1
            elif img["status"] == "OKDuplicate":
                duplicadas += 1
            else:
                print(f"  {img.get('sourceUrl') or ''} -> {img['status']}")
    print(f"Subidas: {subidas}  ya existentes: {duplicadas}")

    iteracion = cv.pedir("POST", "/train")
    print(f"Entrenando iteración {iteracion['name']}…")
    while iteracion["status"] not in ("Completed", "Failed"):
        time.sleep(10)
        iteracion = cv.pedir("GET", f"/iterations/{iteracion['id']}")
        print(f"  estado: {iteracion['status']}")
    if iteracion["status"] != "Completed":
        sys.exit("El entrenamiento falló.")

    rendimiento = cv.pedir("GET", f"/iterations/{iteracion['id']}/performance", {"threshold": 0.5})
    print(f"Precisión {rendimiento['precision']:.2%}  Recall {rendimiento['recall']:.2%}")
    for t in rendimiento.get("perTagPerformance", []):
        print(f"  {t['name']}: precisión {t['precision']:.2%}  recall {t['recall']:.2%}")

    if args.publicar:
        nombre = cfg.get("CUSTOMVISION_PUBLISH_NAME")
        recurso = cfg.get("CUSTOMVISION_PREDICTION_RESOURCE_ID")
        if not nombre or not recurso:
            sys.exit("Para publicar faltan CUSTOMVISION_PUBLISH_NAME y CUSTOMVISION_PREDICTION_RESOURCE_ID.")
        # Un nombre publicado solo puede estar en una iteración: se retira de la anterior.
        for it in cv.pedir("GET", "/iterations"):
            if it.get("publishName") == nombre and it["id"] != iteracion["id"]:
                cv.pedir("DELETE", f"/iterations/{it['id']}/publish")
        cv.pedir("POST", f"/iterations/{iteracion['id']}/publish",
                 {"publishName": nombre, "predictionId": recurso})
        print(f"Iteración {iteracion['name']} publicada como {nombre!r}.")
    else:
        print("No se publicó (usa --publicar para que el backend use esta iteración).")


if __name__ == "__main__":
    main()
