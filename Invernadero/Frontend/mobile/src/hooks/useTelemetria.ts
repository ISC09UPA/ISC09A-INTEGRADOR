import { telemetriaService } from '@/services';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { backendApiEnabled } from '../../services/backendApi';
import { enviarOEncolar } from '../../services/offline';
import type { DatosMedicion } from '../../services/telemetriaService';
import type { EstadoDispositivo } from '../../types';

/**
 * Cada cuánto se le pregunta su estado a la Raspberry. Cada consulta pasa por IoT Hub (cuota diaria),
 * y la barra de pestañas la mantiene activa mientras la app está abierta. Después de un comando
 * (regar, ventilador…) el estado se actualiza al momento, sin esperar este intervalo.
 */
const INTERVALO_ESTADO_MS = 60_000;

export function useDispositivo() {
  return useQuery({
    queryKey: ['dispositivo'],
    queryFn: telemetriaService.estadoDispositivo,
    enabled: backendApiEnabled,
    refetchInterval: INTERVALO_ESTADO_MS,
    // Abrir otra pantalla que también muestra el estado no dispara una consulta extra
    staleTime: INTERVALO_ESTADO_MS,
    retry: false,
  });
}

/** Promedios por día de los últimos `dias` días y agua de los riegos. */
export function useHistorialDiario(dias = 14) {
  return useQuery({
    queryKey: ['historial', dias],
    queryFn: () => telemetriaService.historialDiario(dias),
    enabled: backendApiEnabled,
    staleTime: 5 * 60_000,
  });
}

/** Predicción del modelo de Azure ML (o "faltan datos"). */
export function usePrediccion() {
  return useQuery({
    queryKey: ['prediccion'],
    queryFn: telemetriaService.prediccion,
    enabled: backendApiEnabled,
    staleTime: 10 * 60_000,
    retry: false,
  });
}

export function useRegarAhora() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (vars: { plantaId: string; volumenMl: number; operador: string }) =>
      telemetriaService.regarAhora(vars.plantaId, vars.volumenMl, vars.operador),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['eventos'] });
      // Lecturas y último riego de Inicio (sin esperar al siguiente refresco de 30 s)
      qc.invalidateQueries({ queryKey: ['backend'] });
      qc.invalidateQueries({ queryKey: ['dispositivo'] });
    },
  });
}

type TipoActuador = 'bomba' | 'ventilador' | 'lampara' | 'modoAuto' | 'emergencia';

/** valor null solo aplica al ventilador y a la lámpara: los regresa a automático. */
const ACCIONES: Record<TipoActuador, (valor: boolean | null) => Promise<EstadoDispositivo>> = {
  bomba: (valor) => telemetriaService.alternarBomba(Boolean(valor)),
  ventilador: (valor) => telemetriaService.alternarVentilador(valor),
  lampara: (valor) => telemetriaService.alternarLampara(valor),
  modoAuto: (valor) => telemetriaService.establecerModoAuto(Boolean(valor)),
  emergencia: () => telemetriaService.paradaEmergencia(),
};

export function useActuador() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ tipo, valor }: { tipo: TipoActuador; valor?: boolean | null }) =>
      ACCIONES[tipo](valor === undefined ? false : valor),
    onSuccess: (estado) => {
      qc.setQueryData(['dispositivo'], estado);
      qc.invalidateQueries({ queryKey: ['eventos'] });
    },
  });
}

export function useMediciones() {
  return useQuery({
    queryKey: ['mediciones'],
    queryFn: telemetriaService.listarMediciones,
    enabled: backendApiEnabled,
  });
}

/** Sin conexión la medición se guarda en la cola y se manda sola al volver la red (estado "en_cola"). */
export function useRegistrarMedicion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (datos: DatosMedicion) =>
      enviarOEncolar({ tipo: 'medicion', datos }, (llave) => telemetriaService.registrarMedicion(datos, llave)),
    onSuccess: (resultado) => {
      if (resultado.estado !== 'enviado') return;
      qc.invalidateQueries({ queryKey: ['mediciones'] });
      qc.invalidateQueries({ queryKey: ['prediccion'] });
    },
  });
}

/** Manda a la Raspberry el umbral de humedad sugerido por el modelo. */
export function useAplicarUmbral() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telemetriaService.aplicarUmbral,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dispositivo'] }),
  });
}

/** Después de tomar_foto la foto se sube en segundo plano: se vuelve a pedir la última unas veces. */
export const REVISAR_FOTO_MS = [5_000, 15_000, 30_000];

export function useTomarFoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telemetriaService.tomarFoto,
    onSuccess: () => {
      for (const ms of REVISAR_FOTO_MS) {
        setTimeout(() => void qc.invalidateQueries({ queryKey: ['fotoCamara'] }), ms);
      }
    },
  });
}

/** Ajustes del riego (solo admin): humedad mínima, modo automático, ventilador y lámpara. */
export type AjusteRiego =
  | { tipo: 'umbral'; humedadMinima: number }
  | { tipo: 'modoAuto'; activo: boolean }
  | { tipo: 'ventilador'; encenderC: number; apagarC: number }
  | { tipo: 'lampara'; encenderLux: number; apagarLux: number };

export function useAplicarAjuste() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ajuste: AjusteRiego): Promise<string> => {
      switch (ajuste.tipo) {
        case 'umbral':
          return telemetriaService.aplicarUmbral(ajuste.humedadMinima);
        case 'modoAuto':
          await telemetriaService.establecerModoAuto(ajuste.activo);
          return ajuste.activo ? 'Riego automático activado' : 'Riego automático pausado';
        case 'ventilador':
          return telemetriaService.aplicarAjusteVentilador(ajuste.encenderC, ajuste.apagarC);
        case 'lampara':
          return telemetriaService.aplicarAjusteLampara(ajuste.encenderLux, ajuste.apagarLux);
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['dispositivo'] }),
  });
}
