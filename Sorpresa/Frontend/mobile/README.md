# LockerSmart: app móvil (Expo SDK 58)

```bash
npm install
npx expo start          # Expo Go / emulador / web
npx tsc --noEmit        # tipos
npx expo lint           # lint
```

- `.env`: `EXPO_PUBLIC_API_URL` (URL del backend) y `EXPO_PUBLIC_MODO_VISTA` (`0` = backend real, `1` = demostración).
  En un celular físico con `npx expo start`, una URL local (`10.0.2.2`/`localhost`) se cambia sola por la IP de tu PC.
- Notificaciones push: requieren un build de EAS (no Expo Go) y `eas init`. Ver `docs/AZURE_PASO_A_PASO.md` §9.

| Carpeta | Contenido |
|---|---|
| `src/app/` | pantallas (Expo Router): `(auth)` login/registro/recuperar, `(app)` inicio, lockers, rentas, actividad, perfil |
| `src/components/` | `auth`, `home`, `lockers`, `rentas`, `sistema` (conexión, errores), `ui` (botones, campos, pantalla) |
| `src/api/` | cliente HTTP con reintentos, WebSocket, caché y cola sin conexión, notificaciones |
| `src/context/`, `src/hooks/` | sesión, conexión, modo admin y datos en vivo |
| `pruebas/` | recorrido de celular con Playwright y servidor estático para el build web |
| `public/` | `staticwebapp.config.json` para Azure Static Web Apps |
