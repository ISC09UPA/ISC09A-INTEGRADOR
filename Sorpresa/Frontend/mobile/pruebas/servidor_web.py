"""Servidor estático para el build web exportado (expo export --platform web).

Uso: python pruebas/servidor_web.py <carpeta-export> [puerto=8081]
Resuelve las rutas de Expo Router (/rentas/123 -> rentas/[id].html) como lo haría
un hosting con reescrituras (Azure Static Web Apps usa staticwebapp.config.json).
"""
import http.server
import os
import re
import sys

RAIZ = os.path.abspath(sys.argv[1])
PUERTO = int(sys.argv[2]) if len(sys.argv) > 2 else 8081


class Manejador(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=RAIZ, **k)

    def translate_path(self, path):
        limpio = path.split("?")[0].split("#")[0].strip("/")
        for cand in (limpio, limpio + ".html", os.path.join(limpio, "index.html")):
            f = os.path.join(RAIZ, cand)
            if cand and os.path.isfile(f):
                return f
        if not limpio:
            return os.path.join(RAIZ, "index.html")
        if re.match(r"rentas/[^/]+$", limpio):
            return os.path.join(RAIZ, "rentas", "[id].html")
        return os.path.join(RAIZ, "index.html")

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    print(f"Sirviendo {RAIZ} en http://localhost:{PUERTO}", flush=True)
    http.server.ThreadingHTTPServer(("0.0.0.0", PUERTO), Manejador).serve_forever()
