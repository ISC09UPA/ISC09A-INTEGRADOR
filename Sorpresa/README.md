# LockerSmart: lockers inteligentes de renta

App móvil (Expo) + API .NET 10 en Azure + agente en Raspberry Pi. El usuario renta un locker,
lo abre con validación facial (Custom Vision) y la Pi confirma la apertura y la devolución.

```
App (Expo) ──HTTPS + WebSocket──► API .NET (App Service) ◄──Service Bus──► Raspberry Pi
                                   │  Azure SQL · Blob · Custom Vision · correo · push
```

## Estructura

```text
Sorpresa/
├── backend/                         API .NET 10 (solución ProyectoInteligente.slnx)
│   ├── ProyectoInteligente.API/         endpoints, WebSocket /ws, arranque y configuración
│   ├── ProyectoInteligente.Application/ interfaces y DTOs
│   ├── ProyectoInteligente.Domain/      entidades
│   ├── ProyectoInteligente.Infrastructure/ EF Core, migraciones, Azure, workers
│   ├── pruebas/                         host de pruebas + suites Node (tiempo real, mejoras, Custom Vision)
│   └── herramientas/                    user secrets, entrenamiento de Custom Vision
├── Frontend/mobile/                 app Expo (Android/iOS/web)
│   ├── src/app/                         pantallas (Expo Router)
│   ├── src/components/                  auth · home · lockers · rentas · sistema · ui
│   ├── src/api/                         cliente HTTP, WebSocket, modo sin conexión, push
│   └── pruebas/                         recorrido de celular (Playwright)
├── raspberry/                       agente de la Pi
│   ├── device_agent.py · hardware.py    servicio (Service Bus ↔ GPIO)
│   ├── deploy/                          instalador y servicio systemd
│   ├── pruebas/                         unitarias, resiliencia, contrato y endpoints
│   ├── herramientas/                    utilidades (simular_evento.py)
│   └── legado/                          programas anteriores (CodigoLocker*, .ino); no se usan
├── docs/                            guías (ver abajo) y colección de Postman
└── _archivo/                        compilaciones y .zip viejos (ignorada por git; se puede borrar)
```

## Inicio rápido (local)

> Guía completa, paso a paso (celular con Expo Go + Azure App Service): [docs/PASO_A_PASO_EXPO_Y_APP_SERVICE.md](docs/PASO_A_PASO_EXPO_Y_APP_SERVICE.md).

```powershell
# 1) Claves en User Secrets (se piden ocultas)
cd backend
powershell -ExecutionPolicy Bypass -File .\herramientas\configurar_user_secrets.ps1
powershell -ExecutionPolicy Bypass -File .\herramientas\iniciar_local.ps1   # revisa claves, muestra tu IP y arranca en http://0.0.0.0:5106

# 2) App
cd ..\Frontend\mobile
npm install
npx expo start            # en el celular usa la IP de tu PC automáticamente
```

## Pruebas

| Qué | Comando |
|---|---|
| Agente Raspberry (sin hardware) | `cd raspberry && python -m unittest discover -s pruebas` |
| Host de pruebas (API real + SQLite + Pi simulada) | `cd backend/pruebas/LockerSmart.HostPruebas && dotnet run -- 5106` |
| Tiempo real, mejoras, Custom Vision | `node --test backend/pruebas/*.test.mjs` (con el host en :5106) |
| Endpoints extremo a extremo | ver [docs/DESPLIEGUE.md §4](docs/DESPLIEGUE.md) |
| Recorrido de celular | `node Frontend/mobile/pruebas/recorrido_celular.mjs <carpeta-capturas>` |
| App | `cd Frontend/mobile && npx tsc --noEmit && npx expo lint` |

Todo esto corre en el CI (`.github/workflows/sorpresa-locker-ci.yml`, en la raíz del repo `ISC09A-INTEGRADOR`). El CD está en `sorpresa-locker-cd.yml`.

## Documentación

| Documento | Contenido |
|---|---|
| [docs/AZURE_PASO_A_PASO.md](docs/AZURE_PASO_A_PASO.md) | Azure de cero o actualización: SQL, Service Bus, Custom Vision, App Service, CI/CD, EAS, Pi |
| [docs/DESPLIEGUE.md](docs/DESPLIEGUE.md) | despliegue resumido, pruebas, tiempo real/sin conexión, funciones y ejecución local |
| [docs/REFERENCIA_BACKEND.md](docs/REFERENCIA_BACKEND.md) | configuración detallada del backend (CORS, migraciones, variables, problemas frecuentes) |
| [docs/GUIA_PRUEBAS_RASPBERRY.md](docs/GUIA_PRUEBAS_RASPBERRY.md) | pruebas del hardware y contratos con la Pi |
