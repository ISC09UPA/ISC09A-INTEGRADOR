import type { Locker, Usuario } from '@/types';

export const modoVista = process.env.EXPO_PUBLIC_MODO_VISTA === '1';

export const usuarioDemo: Usuario = {
  id: 1,
  nombre: 'María Locker',
  email: 'maria@lockersmart.com',
  rol: 'Administrador',
  tieneRostro: true,
  fotoUrl: null,
};

export const lockersDemo: Locker[] = [
  { id: 1, codigo: 'A-01', estado: 'Disponible', pesoMaximoKg: 20, pesoActualKg: 0, puertaCerrada: true },
  { id: 2, codigo: 'A-02', estado: 'Ocupado', pesoMaximoKg: 20, pesoActualKg: 4.2, puertaCerrada: true },
  { id: 3, codigo: 'A-03', estado: 'Disponible', pesoMaximoKg: 15, pesoActualKg: 0, puertaCerrada: true },
  { id: 4, codigo: 'B-01', estado: 'Mantenimiento', pesoMaximoKg: 25, pesoActualKg: 0, puertaCerrada: false },
  { id: 5, codigo: 'B-02', estado: 'Disponible', pesoMaximoKg: 25, pesoActualKg: 0, puertaCerrada: true },
  { id: 6, codigo: 'B-03', estado: 'Ocupado', pesoMaximoKg: 10, pesoActualKg: 2.8, puertaCerrada: true },
];
