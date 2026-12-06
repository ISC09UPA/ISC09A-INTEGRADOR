import { Boton } from '@/components/ui/Botones';
import { Card } from '@/components/ui/Card';
import { usePermisos } from '@/hooks/usePermisos';
import { useAplicarRiegoEspecie, useDispositivo, useRiegoSugerido } from '@/hooks/useTelemetria';
import { useTema } from '@/hooks/useTema';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { normalizarEspecie } from '../../../services/catalogoEspecies';
import { MENSAJE_SIN_RED, useSinRed } from '../../../services/offline/conexion';
import type { RiegoSugerido } from '../../../services/telemetriaService';
import { hapticoError, hapticoExito } from '../../../utils/haptico';

/** Especies cuya sugerencia se descartó en este teléfono (no se vuelve a mostrar). */
export const CLAVE_DESCARTADAS = 'riegoEspecie.descartadas';

/** Lista de especies descartadas (null mientras se lee) y cómo agregar una. */
export function useEspeciesDescartadas(): [string[] | null, (especie: string) => Promise<void>] {
  const [descartadas, setDescartadas] = useState<string[] | null>(null);

  useEffect(() => {
    let vigente = true;
    AsyncStorage.getItem(CLAVE_DESCARTADAS)
      .then((texto) => {
        const lista: unknown = texto ? JSON.parse(texto) : [];
        if (vigente) setDescartadas(Array.isArray(lista) ? lista.filter((e) => typeof e === 'string') : []);
      })
      .catch(() => vigente && setDescartadas([]));
    return () => {
      vigente = false;
    };
  }, []);

  const descartar = useCallback(async (especie: string) => {
    const clave = normalizarEspecie(especie);
    const nueva = [...new Set([...(descartadas ?? []), clave])];
    setDescartadas(nueva);
    await AsyncStorage.setItem(CLAVE_DESCARTADAS, JSON.stringify(nueva)).catch(() => undefined);
  }, [descartadas]);

  return [descartadas, descartar];
}

export function textoSugerencia(s: RiegoSugerido): string {
  return (
    `La cámara detectó ${s.especie} (humedad ideal ${s.humedadIdealBaja}–${s.humedadIdealAlta}%). ` +
    `¿Ajustar el riego a ${s.humedadMinima}% → ${s.humedadObjetivo}%?`
  );
}

/** ¿El umbral que reporta la Raspberry ya es el sugerido? null si no se sabe (no contestó). */
export function yaAplicado(
  s: RiegoSugerido,
  actual: { humedadMinima?: number; humedadObjetivo?: number } | undefined,
): boolean | null {
  if (actual?.humedadMinima == null || actual.humedadObjetivo == null) return null;
  return Math.round(actual.humedadMinima) === s.humedadMinima && Math.round(actual.humedadObjetivo) === s.humedadObjetivo;
}

/**
 * Inicio: si la cámara de la Raspberry detectó la misma especie 2 veces seguidas (≥ 70 %) y el riego actual es otro,
 * pregunta si se ajusta al de su ficha. Nunca cambia nada solo: lo confirma una persona con "Ajustar riego"
 * (operador o admin). Descartada, no se vuelve a mostrar para esa especie.
 */
export function SugerenciaRiegoCard() {
  const tema = useTema();
  const sugerencia = useRiegoSugerido();
  const dispositivo = useDispositivo();
  const { puedeControlar } = usePermisos();
  const sinRed = useSinRed();
  const aplicar = useAplicarRiegoEspecie();
  const [descartadas, descartar] = useEspeciesDescartadas();
  const [mensaje, setMensaje] = useState<string | null>(null);

  const s = sugerencia.data;
  if (!s || descartadas === null || descartadas.includes(normalizarEspecie(s.especie))) return null;
  // Solo si se sabe el riego actual y es distinto (sin la Raspberry no se puede comparar ni aplicar)
  if (yaAplicado(s, dispositivo.data) !== false) return null;

  const conectada = !sinRed && dispositivo.data?.respondeComandos === true;

  function ajustar(sugerido: RiegoSugerido) {
    setMensaje(null);
    aplicar
      .mutateAsync({ humedadMinima: sugerido.humedadMinima, humedadObjetivo: sugerido.humedadObjetivo })
      .then((m) => {
        hapticoExito();
        setMensaje(m);
      })
      .catch(() => hapticoError());
  }

  return (
    <Card className="gap-2">
      <View className="flex-row items-center gap-2">
        <MaterialCommunityIcons name="sprout" size={20} color={tema.primary} />
        <Text className="flex-1 text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
          Riego según la especie
        </Text>
      </View>

      <Text className="text-body-md text-on-surface">{textoSugerencia(s)}</Text>

      {/* Los botones bajan a otra línea si no caben (columna angosta, letra grande) */}
      <View className="flex-row flex-wrap gap-2">
        {puedeControlar && (
          <Boton
            texto={aplicar.isPending ? 'Aplicando…' : 'Ajustar riego'}
            onPress={() => ajustar(s)}
            cargando={aplicar.isPending}
            deshabilitado={!conectada}
            className="min-w-[140px] flex-1"
          />
        )}
        <Boton
          texto="Descartar"
          variante="secundario"
          onPress={() => void descartar(s.especie)}
          deshabilitado={aplicar.isPending}
          className="min-w-[140px] flex-1"
        />
      </View>

      {puedeControlar && sinRed && (
        <Text className="text-[11px] text-on-surface-variant">{MENSAJE_SIN_RED}.</Text>
      )}
      {mensaje && <Text className="text-body-sm text-primary">{mensaje}</Text>}
      {aplicar.error && <Text className="text-body-sm text-error">{aplicar.error.message}</Text>}
    </Card>
  );
}
