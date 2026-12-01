/**
 * Tipos que espejan los DTOs del backend (CiudadInteligente.Application/DTOs).
 * Si cambias un DTO alla, cambialo aqui tambien.
 */

export type ColorLuz = 'verde' | 'amarillo' | 'rojo';
export type NivelTrafico = 'bajo' | 'medio' | 'alto';
export type ModoCruce = 'auto' | 'manual' | 'ambulancia';
export type ModoOperacion = 'adaptativo' | 'fijo' | 'manual';
export type TipoEmergencia = 'medica' | 'incendio' | 'seguridad';

/** TODOS_ROJO, VERDE, PARPADEO, AMARILLO, ROJO_FIN, MANUAL, AMBULANCIA o DESCONOCIDA. */
export type FaseCruce = string;

export interface AccesoEstadoDto {
  numero: number;
  nombre: string;
  /** null = LED apagado (p. ej. recien entrado a manual). */
  color: ColorLuz | null;
  vehiculos: number;
  nivel: NivelTrafico;
}

export interface EstadoCruceDto {
  modo: ModoCruce;
  adaptativo: boolean;
  esp32Conectado: boolean;
  /** 0 = todos en rojo; 1-4 = acceso con el turno. */
  accesoEnTurno: number;
  fase: FaseCruce;
  duracionFaseMs: number;
  msTranscurridos: number;
  accesos: AccesoEstadoDto[];
  totalVehiculos: number;
  accesoAmbulancia: number | null;
  actualizadoEn: string;
}

export interface ColorAccesoDto {
  acceso: number;
  color: ColorLuz;
}

export interface SolicitudEmergenciaDto {
  unidad: string;
  acceso: number;
  tipo: TipoEmergencia;
  etaMinutos: number;
}

export interface EmergenciaDto {
  id: number;
  unidad: string;
  acceso: number;
  nombreAcceso: string;
  tipo: TipoEmergencia;
  etaMinutos: number;
  solicitadaEn: string;
  finalizadaEn: string | null;
  activa: boolean;
  /** false = el corredor se activo pero no se pudo guardar en la base de datos. */
  registrada: boolean;
}

// ---------------------------------------------------------------------------
// Sesion y usuarios (Application/DTOs/UsuarioDtos.cs)
// ---------------------------------------------------------------------------

export type RolUsuario = 'administrador' | 'operador';

/**
 * Rol que se asume cuando NO hay sesion: el usuario normal (ciudadano). No es
 * una cuenta del backend; solo ve lo de /publico (estado del cruce y trafico).
 */
export type RolApp = RolUsuario | 'ciudadano';

export interface UsuarioDto {
  id: number;
  usuario: string;
  nombreCompleto: string;
  rol: RolUsuario;
  creadoEn: string;
}

export interface SesionDto {
  token: string;
  expiraEn: string;
  usuario: UsuarioDto;
}

export interface CrearUsuarioDto {
  usuario: string;
  nombreCompleto: string;
  contrasena: string;
  rol: RolUsuario;
}

// ---------------------------------------------------------------------------
// Estadisticas (Application/DTOs/EstadisticasDtos.cs)
// ---------------------------------------------------------------------------

export type Tendencia = 'sube' | 'baja' | 'estable';

export interface AccesoTraficoDto {
  numero: number;
  nombre: string;
  vehiculos: number;
  nivel: NivelTrafico;
}

export interface TraficoActualDto {
  total: number;
  nivel: NivelTrafico;
  accesos: AccesoTraficoDto[];
  /** Vehiculos que suele haber a esta hora (null sin historial). */
  promedioNormal: number | null;
  comparadoConNormal: 'menos' | 'normal' | 'mas' | null;
}

export interface FlujoHoraDto {
  hora: number;
  promedio: number;
  /** Indice 0 = Norte. */
  porAcceso: number[];
  maximo: number;
  muestras: number;
  nivel: NivelTrafico | null;
}

export interface FlujoDiaDto {
  /** 0 = domingo ... 6 = sabado. */
  dia: number;
  nombre: string;
  promedio: number;
  muestras: number;
}

export interface MejorHoraDto {
  hora: number;
  promedio: number;
  nivel: NivelTrafico;
  enHoras: number | null;
}

export interface PuntoPrediccionDto {
  minutos: number;
  hora: string;
  totalEstimado: number;
  nivel: NivelTrafico;
  tendencia: Tendencia;
}

export interface PrediccionDto {
  actualReciente: number;
  puntos: PuntoPrediccionDto[];
  congestionPrevista: boolean;
  aviso: string | null;
  metodo: string;
}

export interface ComparativoAccesoDto {
  numero: number;
  nombre: string;
  fijoSegundos: number;
  adaptativoSegundos: number;
}

export interface ComparativoDto {
  esperaFijoSegundos: number;
  esperaAdaptativoSegundos: number;
  /** Positivo = el adaptativo espera menos. */
  mejoraPorcentaje: number;
  cicloFijoSegundos: number;
  cicloAdaptativoSegundos: number;
  muestras: number;
  vehiculosAnalizados: number;
  porAcceso: ComparativoAccesoDto[];
  ahora: ComparativoAccesoDto;
  modelo: string;
}

export interface ResumenEstadisticasDto {
  generadoEn: string;
  zonaHoraria: string;
  diasAnalizados: number;
  muestras: number;
  actual: TraficoActualDto;
  flujoPorHora: FlujoHoraDto[];
  flujoPorDia: FlujoDiaDto[];
  horasPico: number[];
  mejorHora: MejorHoraDto | null;
  mejorHoraProxima: MejorHoraDto | null;
  prediccion: PrediccionDto;
  comparativo: ComparativoDto;
}

// ---------------------------------------------------------------------------
// Vista publica, sin cuenta (Application/DTOs/PublicoDtos.cs)
// ---------------------------------------------------------------------------

/** GET /publico/cruce: como EstadoCruceDto pero sin lo interno (ESP32, modo fijo/adaptativo, acceso de ambulancia). */
export interface EstadoPublicoDto {
  modo: ModoCruce;
  accesoEnTurno: number;
  fase: FaseCruce;
  duracionFaseMs: number;
  msTranscurridos: number;
  accesos: AccesoEstadoDto[];
  totalVehiculos: number;
  /** true = hay un corredor de emergencia en curso. */
  emergenciaActiva: boolean;
  actualizadoEn: string;
}

/** GET /publico/trafico. */
export interface TraficoPublicoDto {
  generadoEn: string;
  zonaHoraria: string;
  actual: TraficoActualDto;
  prediccion: PrediccionDto;
  flujoPorHora: FlujoHoraDto[];
  horasPico: number[];
  mejorHora: MejorHoraDto | null;
  mejorHoraProxima: MejorHoraDto | null;
}
