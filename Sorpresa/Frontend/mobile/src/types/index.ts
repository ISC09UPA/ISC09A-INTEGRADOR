export type Rol = 'Usuario' | 'Administrador';
export type LockerEstado = 'Disponible' | 'Ocupado' | 'Mantenimiento';

export interface Usuario {
  id: number;
  nombre: string;
  email: string;
  rol: Rol;
  tieneRostro: boolean;
  fotoUrl?: string | null;
}

export interface AuthResponse {
  token: string;
  usuario: Usuario;
}

export type TipoImagen = 'image/jpeg' | 'image/png';

export interface FotoAdjunto {
  uri: string;
  name: string;
  type: TipoImagen;
  file?: File;
}

export interface Locker {
  id: number;
  codigo: string;
  estado: LockerEstado;
  pesoMaximoKg: number;
  pesoActualKg: number;
  puertaCerrada: boolean;
}

export type RentaEstado = 'Activa' | 'Finalizada' | 'Excedida';

export type ComandoEstado =
  | 'Pendiente'
  | 'Enviado'
  | 'Ejecutado'
  | 'Rechazado'
  | 'Expirado'
  | 'ErrorEnvio';

/** Respuesta 202 de POST /api/dispositivos/rentas/{id}/abrir. */
export interface SolicitudApertura {
  commandId: string;
  locker: string;
  status: string;
  message: string;
}

/** Respuesta de GET /api/dispositivos/comandos/{commandId}. */
export interface ComandoDispositivo {
  commandId: string;
  lockerCodigo: string;
  rentaId: number | null;
  accion: string;
  estado: ComandoEstado;
  motivo: string | null;
  respuestaDispositivo: string | null;
  creadoUtc: string;
  actualizadoUtc: string | null;
}

/** Formato real devuelto por /api/rentas (entidad Renta del backend). */
export interface Renta {
  id: number;
  usuarioId: number;
  lockerId: number;
  inicio: string;
  fin: string;
  fechaFinalizacion: string | null;
  pesoDeclaradoKg: number;
  pesoInicialKg: number | null;
  pesoFinalKg: number | null;
  estado: RentaEstado;
}

/** Cuerpo exacto que recibe POST /api/rentas. */
export interface CrearRentaRequest {
  pesoDeclaradoKg: number;
  duracionHoras: number;
}
