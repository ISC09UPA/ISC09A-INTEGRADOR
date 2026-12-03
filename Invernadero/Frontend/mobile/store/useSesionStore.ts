import { create } from 'zustand';
import * as authService from '../services/authService';
import { siNoAutorizado } from '../services/backendApi';
import { desregistrarPush } from '../services/notificacionesServices';
import type { Usuario } from '../types';

// Store de sesión (Zustand). La persistencia real vive en SecureStore a
// través de authService, así que este store es un reflejo en memoria.

interface EstadoSesion {
  usuario: Usuario | null;
  /** true mientras se resuelve si hay sesión guardada (splash). */
  inicializando: boolean;
  /** Modo del dispositivo simulado: alterna desde Perfil. */
  inicializar: () => Promise<void>;
  iniciarSesion: (email: string, contrasena: string) => Promise<Usuario>;
  /** Crea la cuenta sin verificar: la sesión se abre después con verificarCorreo. */
  registrar: (nombre: string, email: string, contrasena: string) => Promise<authService.RegistroPendiente>;
  verificarCorreo: (email: string, codigo: string) => Promise<Usuario>;
  cerrarSesion: () => Promise<void>;
  fijarUsuario: (usuario: Usuario) => void;
  /** Cambia la contraseña (pide la actual) y guarda el token nuevo: las demás sesiones se cierran. */
  cambiarContrasena: (actual: string, nueva: string) => Promise<void>;
  /** "Olvidé mi contraseña": código del correo + contraseña nueva; abre la sesión. */
  restablecerContrasena: (email: string, codigo: string, nueva: string) => Promise<Usuario>;
}

export const useSesion = create<EstadoSesion>((set) => ({
  usuario: null,
  inicializando: true,

  inicializar: async () => {
    const usuario = await authService.usuarioActual();
    set({ usuario, inicializando: false });
    // La sesión guardada ya no sirve (venció, cambió la contraseña o la cuenta): este teléfono deja de recibir push
    if (!usuario) void desregistrarPush();
  },

  iniciarSesion: async (email, contrasena) => {
    const usuario = await authService.iniciarSesion(email, contrasena);
    set({ usuario });
    return usuario;
  },

  registrar: (nombre, email, contrasena) => authService.registrar(nombre, email, contrasena),

  verificarCorreo: async (email, codigo) => {
    const usuario = await authService.verificarCorreo(email, codigo);
    set({ usuario });
    return usuario;
  },

  cerrarSesion: async () => {
    // El teléfono deja de recibir las alertas del invernadero
    await desregistrarPush();
    await authService.cerrarSesion();
    set({ usuario: null });
  },

  fijarUsuario: (usuario) => set({ usuario }),

  cambiarContrasena: async (actual, nueva) => {
    const usuario = await authService.cambiarContrasena(actual, nueva);
    set({ usuario });
  },

  restablecerContrasena: async (email, codigo, nueva) => {
    const usuario = await authService.restablecerContrasena(email, codigo, nueva);
    set({ usuario });
    return usuario;
  },
}));

// Si la API responde 401 (token vencido, cuenta desactivada, otro rol u otra contraseña) se cierra la sesión,
// el teléfono deja de recibir push y la app vuelve al login.
siNoAutorizado(() => {
  void desregistrarPush();
  void authService.cerrarSesion();
  useSesion.setState({ usuario: null });
});
