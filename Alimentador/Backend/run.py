#!/usr/bin/env python3
"""Carga .env sin imprimir secretos y ejecuta el backend. Funciona en bash y fish."""
import os
import shutil
import subprocess
from pathlib import Path

folder = Path(__file__).resolve().parent
settings = folder / ".env"
if settings.exists():
    for line in settings.read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        os.environ.setdefault(key.strip(), value)
dotnet = shutil.which("dotnet") or str(Path.home() / ".dotnet/dotnet")
raise SystemExit(subprocess.call([dotnet, "run", "--no-launch-profile", "--project", "AlimentadorInteligente.API"], cwd=folder))
