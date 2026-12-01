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
  registrar: (nombre: string, email: string, contrasena: string) => Promise<Usuario>;
  cerrarSesion: () => Promise<void>;
  fijarUsuario: (usuario: Usuario) => void;
}

export const useSesion = create<EstadoSesion>((set) => ({
  usuario: null,
  inicializando: true,

  inicializar: async () => {
    const usuario = await authService.usuarioActual();
    set({ usuario, inicializando: false });
  },

  iniciarSesion: async (email, contrasena) => {
    const usuario = await authService.iniciarSesion(email, contrasena);
    set({ usuario });
    return usuario;
  },

  registrar: async (nombre, email, contrasena) => {
    const usuario = await authService.registrar(nombre, email, contrasena);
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
}));

// Si la API responde 401 (token vencido o cuenta desactivada) se cierra la sesión y la app vuelve al login.
siNoAutorizado(() => {
  void authService.cerrarSesion();
  useSesion.setState({ usuario: null });
});
