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
  /** Solo en login facial: token normal (8 h) para mantener la sesión de la app. */
  tokenSesion?: string | null;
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
  /** Último latido de la Raspberry (null = el locker no tiene dispositivo conectado). */
  ultimoLatidoUtc?: string | null;
}

export type RentaEstado = 'Activa' | 'Finalizada' | 'Excedida' | 'Cancelada';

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
  /** Costo en MXN según la tarifa por hora. */
  costo?: number;
  notaAdministrador?: string | null;
}

export type NivelActividad = 'info' | 'exito' | 'alerta';

/** Elemento del historial real (GET /api/actividad). */
export interface ActividadItem {
  id: string;
  tipo: 'renta' | 'comando' | 'evento';
  titulo: string;
  detalle: string;
  fechaUtc: string;
  rentaId: number | null;
  lockerCodigo: string | null;
  nivel: NivelActividad;
}

/** Cuerpo exacto que recibe POST /api/rentas. */
export interface CrearRentaRequest {
  pesoDeclaradoKg: number;
  duracionHoras: number;
}
