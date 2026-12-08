import { telemetriaService } from '@/services';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { backendApiEnabled } from '../../services/backendApi';
import { enviarOEncolar } from '../../services/offline';
import type { DatosMedicion } from '../../services/telemetriaService';
import type { EstadoDispositivo } from '../../types';

/**
 * Cada cuánto se le pregunta su estado a la Raspberry. Cada consulta pasa por IoT Hub (cuota diaria),
 * y la barra de pestañas la mantiene activa mientras la app está abierta: no se baja de 60 s.
 */
export const INTERVALO_ESTADO_MS = 60_000;

/** Mientras riega (bomba encendida o sesión de riego en curso) se pregunta más seguido, hasta que termine. */
export const INTERVALO_REGANDO_MS = 3_000;

/** Después de un comando la Raspberry lo aplica en su siguiente vuelta: el estado se vuelve a pedir a los 2 y 5 s. */
export const REFRESCAR_ESTADO_MS = [2_000, 5_000];

export function intervaloEstado(estado: EstadoDispositivo | undefined): number {
  return estado?.bomba === true || estado?.riegoEnCurso === true ? INTERVALO_REGANDO_MS : INTERVALO_ESTADO_MS;
}

export function useDispositivo() {
  return useQuery({
    queryKey: ['dispositivo'],
    queryFn: telemetriaService.estadoDispositivo,
    enabled: backendApiEnabled,
    refetchInterval: (query) => intervaloEstado(query.state.data),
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

/**
 * Programa las consultas de ['dispositivo'] a los 2 y 5 s de un comando. Los temporizadores se cancelan al
 * desmontar la pantalla. Lo usan los hooks de comandos y la voz.
 */
export function useRefrescarEstado(): () => void {
  const qc = useQueryClient();
  return useTemporizadores(qc, ['dispositivo'], REFRESCAR_ESTADO_MS);
}

function useTemporizadores(qc: QueryClient, queryKey: readonly unknown[], tiempos: number[]): () => void {
  const pendientes = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const activos = pendientes.current;
    return () => {
      activos.forEach(clearTimeout);
      activos.clear();
    };
  }, []);
  return useCallback(() => {
    for (const ms of tiempos) {
      const t = setTimeout(() => {
        pendientes.current.delete(t);
        void qc.invalidateQueries({ queryKey });
      }, ms);
      pendientes.current.add(t);
    }
    // queryKey y tiempos son constantes de quien llama
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc]);
}

/** Riegos manuales que quedan hoy (máximo por día de México, Riego__MaxManualesPorDia). */
export function useRiegosManualesHoy() {
  return useQuery({
    queryKey: ['riegosManualesHoy'],
    queryFn: telemetriaService.riegosManualesHoy,
    enabled: backendApiEnabled,
    staleTime: INTERVALO_ESTADO_MS,
    retry: false,
  });
}

export function useRegarAhora() {
  const qc = useQueryClient();
  const refrescar = useRefrescarEstado();
  return useMutation({
    mutationFn: (vars: { plantaId: string; volumenMl: number; operador: string }) =>
      telemetriaService.regarAhora(vars.plantaId, vars.volumenMl, vars.operador),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['eventos'] });
      // Lecturas y último riego de Inicio (sin esperar al siguiente refresco de 30 s)
      qc.invalidateQueries({ queryKey: ['backend'] });
      refrescar();
    },
    // También si se rechazó por el límite del día: el botón muestra cuántos quedan
    onSettled: () => qc.invalidateQueries({ queryKey: ['riegosManualesHoy'] }),
  });
}

type TipoActuador = 'bomba' | 'ventilador' | 'lampara' | 'modoAuto' | 'emergencia';

/** valor null solo aplica al ventilador y a la lámpara: los regresa a automático. */
const ACCIONES: Record<TipoActuador, (valor: boolean | null) => Promise<string>> = {
  bomba: (valor) => telemetriaService.alternarBomba(Boolean(valor)),
  ventilador: (valor) => telemetriaService.alternarVentilador(valor),
  lampara: (valor) => telemetriaService.alternarLampara(valor),
  modoAuto: (valor) => telemetriaService.establecerModoAuto(Boolean(valor)),
  emergencia: () => telemetriaService.paradaEmergencia(),
};

/**
 * Ventilador y lámpara se muestran cambiados al momento (optimista). null = automático: el relé lo decide la
 * Raspberry, así que solo cambia el modo de la lámpara. Si la Raspberry lo rechaza, se regresa al valor anterior.
 */
export function estadoOptimista(
  estado: EstadoDispositivo,
  tipo: TipoActuador,
  valor: boolean | null,
): EstadoDispositivo | null {
  if (tipo === 'ventilador') return valor === null ? estado : { ...estado, ventilador: valor };
  if (tipo === 'lampara') return { ...estado, leds: valor ?? estado.leds, lamparaAuto: valor === null };
  return null;
}

export function useActuador() {
  const qc = useQueryClient();
  const refrescar = useRefrescarEstado();
  return useMutation({
    mutationFn: ({ tipo, valor }: { tipo: TipoActuador; valor?: boolean | null }) =>
      ACCIONES[tipo](valor === undefined ? false : valor),
    onMutate: async ({ tipo, valor }) => {
      const anterior = qc.getQueryData<EstadoDispositivo>(['dispositivo']);
      const optimista = anterior ? estadoOptimista(anterior, tipo, valor === undefined ? false : valor) : null;
      if (!optimista) return { anterior: undefined };
      // Que una consulta en curso no traiga el estado viejo encima del optimista
      await qc.cancelQueries({ queryKey: ['dispositivo'] });
      qc.setQueryData(['dispositivo'], optimista);
      return { anterior };
    },
    onError: (_error, _vars, contexto) => {
      if (contexto?.anterior) qc.setQueryData(['dispositivo'], contexto.anterior);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['eventos'] });
      refrescar();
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
  const refrescar = useRefrescarEstado();
  return useMutation({
    mutationFn: telemetriaService.aplicarUmbral,
    onSuccess: () => refrescar(),
  });
}

/** Riego sugerido por la especie que detectó la cámara (null = sin sugerencia). */
export function useRiegoSugerido() {
  return useQuery({
    queryKey: ['riegoSugerido'],
    queryFn: telemetriaService.riegoSugerido,
    enabled: backendApiEnabled,
    staleTime: 10 * 60_000,
    retry: false,
  });
}

/** "Ajustar riego": manda umbral con mínima y objetivo; el estado se vuelve a pedir a los 2 y 5 s. */
export function useAplicarRiegoEspecie() {
  const refrescar = useRefrescarEstado();
  return useMutation({
    mutationFn: ({ humedadMinima, humedadObjetivo }: { humedadMinima: number; humedadObjetivo: number }) =>
      telemetriaService.aplicarRiegoEspecie(humedadMinima, humedadObjetivo),
    onSuccess: () => refrescar(),
  });
}

/** Después de tomar_foto la foto se sube en segundo plano: se vuelve a pedir la última unas veces. */
export const REVISAR_FOTO_MS = [5_000, 15_000, 30_000];
/** Después de subirla, la API analiza la foto con Custom Vision (hasta ~20 s más): su diagnóstico llega después. */
export const REVISAR_DIAGNOSTICO_MS = [15_000, 30_000, 60_000];
/** Lo que cambia con el diagnóstico de la cámara: Inicio, el historial y el riego según la especie. */
export const CONSULTAS_DEL_DIAGNOSTICO = [['diagnosticos'], ['escaneos'], ['riegoSugerido']] as const;

/**
 * Revisiones que no se cancelan al salir de la pantalla: la foto llega igual, y el botón de Inicio desaparece en
 * cuanto aparece el primer diagnóstico (con useTemporizadores se perderían las revisiones siguientes).
 */
function programarRevisiones(qc: QueryClient, queryKey: readonly unknown[], tiempos: number[]): void {
  for (const ms of tiempos) setTimeout(() => void qc.invalidateQueries({ queryKey }), ms);
}

export function useTomarFoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: telemetriaService.tomarFoto,
    onSuccess: () => {
      programarRevisiones(qc, ['fotoCamara'], REVISAR_FOTO_MS);
      for (const llave of CONSULTAS_DEL_DIAGNOSTICO) programarRevisiones(qc, llave, REVISAR_DIAGNOSTICO_MS);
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
  const refrescar = useRefrescarEstado();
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
    onSuccess: () => refrescar(),
  });
}
