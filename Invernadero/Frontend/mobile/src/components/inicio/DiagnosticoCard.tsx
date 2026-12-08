import { BotonTomarFoto } from '@/components/BotonTomarFoto';
import { textoOrigen } from '@/components/diagnostico/FichaDiagnostico';
import { Card } from '@/components/ui/Card';
import { tamanoCaptura, useAcomodo } from '@/hooks/useAcomodo';
import { usePermisos } from '@/hooks/usePermisos';
import { useDispositivo } from '@/hooks/useTelemetria';
import { useTema } from '@/hooks/useTema';
import { escaneosService } from '@/services';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { backendApiEnabled, conSesion } from '../../../services/backendApi';
import { idDiagnostico } from '../../../services/escaneosService';
import { useSinRed } from '../../../services/offline/conexion';
import type { EscaneoPlanta, EstadoSaludEscaneo } from '../../../types';

const TEXTO_SALUD: Record<EstadoSaludEscaneo, string> = {
  vigorosa_sana: 'Sana',
  observar: 'Observar',
  plaga_detectada: 'Atención',
};

/**
 * Último diagnóstico de la cámara del invernadero (Raspberry), compartido por la tarjeta y el "Óptimo para…" de la
 * humedad. Las fotos del teléfono (identificar para buscar viveros) solo van al historial: no son la planta de aquí.
 */
export function useUltimoDiagnosticoCamara(refetchInterval: number | false = false) {
  return useQuery({
    queryKey: ['diagnosticos', 'ultimo', 'camara'],
    queryFn: escaneosService.ultimoDiagnosticoCamara,
    enabled: backendApiEnabled,
    refetchInterval,
  });
}

/**
 * Cada cuánto Inicio (solo mientras se ve) vuelve a pedir el último diagnóstico de la cámara: la Raspberry toma
 * fotos sola (cada 2 h de día) y sin esto no se verían hasta reabrir la app.
 */
export const REVISAR_ULTIMO_MS = 60_000;

/** Último diagnóstico de la planta del invernadero (cámara de la Raspberry) con la ficha de su especie. */
export function DiagnosticoCard() {
  const tema = useTema();
  const consulta = useUltimoDiagnosticoCamara();
  const d = consulta.data;
  // Foto que no cargó, en qué consulta: se vuelve a intentar en la siguiente (cada minuto mientras se ve Inicio,
  // o al reintentar), así un corte de red no la esconde para siempre
  const intento = `${d?.fotoApi?.cacheKey}@${consulta.dataUpdatedAt}`;
  const [fotoFallida, setFotoFallida] = useState<string | null>(null);
  const conFoto = !!d?.fotoApi && intento !== fotoFallida;

  const color: Record<EstadoSaludEscaneo, string> = {
    vigorosa_sana: tema.primaryContainer,
    observar: tema.tertiaryContainer,
    plaga_detectada: tema.errorContainer,
  };

  return (
    <Card className="gap-2">
      {conFoto && <FotoDelDiagnostico d={d} alFallar={() => setFotoFallida(intento)} />}

      <View className="flex-row items-center gap-2">
        <MaterialIcons name="psychology" size={20} color={tema.primary} />
        <Text className="flex-1 text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
          Último diagnóstico
        </Text>
        {d && (
          <View className="rounded-full px-2 py-0.5" style={{ backgroundColor: color[d.salud] }}>
            <Text className="text-label-sm text-on-surface" style={{ fontWeight: '600' }}>
              {TEXTO_SALUD[d.salud]}
            </Text>
          </View>
        )}
      </View>

      {consulta.isLoading && <Text className="text-body-sm text-on-surface-variant">Consultando…</Text>}

      {consulta.isError && (
        <Pressable onPress={() => void consulta.refetch()} accessibilityRole="button">
          <Text className="text-body-sm text-error">{consulta.error.message} · Toca para reintentar</Text>
        </Pressable>
      )}

      {consulta.isSuccess && !d && <SinFotoDeLaCamara />}

      {d && <Detalle d={d} conFoto={conFoto} />}
    </Card>
  );
}

/** Proporción de la webcam de la Raspberry (1280x720, FOTO_RESOLUCION en Embebidos/config.py). */
export const PROPORCION_CAMARA = 16 / 9;

/**
 * Foto del diagnóstico arriba de la tarjeta (GET /api/Diagnosticos/{id}/imagen con la sesión, en caché por su
 * cacheKey, en memoria y disco: una ya vista se sigue mostrando aunque el servidor la borre por antigüedad), con su
 * proporción y sin pasar del 45 % del alto de la pantalla en horizontal. Al tocarla abre el detalle. Si no carga, se
 * quita el espacio hasta la siguiente consulta.
 */
function FotoDelDiagnostico({ d, alFallar }: { d: EscaneoPlanta; alFallar: () => void }) {
  const { alto: altoPantalla } = useAcomodo();
  const [ancho, setAncho] = useState(0);
  const id = idDiagnostico(d);
  if (!d.fotoApi) return null;
  const tam = tamanoCaptura(ancho, altoPantalla, PROPORCION_CAMARA);

  return (
    <View
      onLayout={(e) => setAncho(e.nativeEvent.layout.width)}
      testID="contenedor-foto-diagnostico"
      // Antes de medir ya ocupa el alto de la foto: la tarjeta no salta al aparecer
      style={ancho > 0 ? undefined : { aspectRatio: PROPORCION_CAMARA, maxHeight: Math.floor(altoPantalla * 0.45) }}
    >
      {ancho > 0 && (
        <Pressable
          onPress={() => id !== null && router.push({ pathname: '/diagnostico/[id]', params: { id: String(id) } })}
          disabled={id === null}
          accessibilityRole="button"
          // El lector de pantalla no lee el texto de encima: origen y hora van en la etiqueta
          accessibilityLabel={`Ver diagnóstico de ${d.especie} · ${textoOrigen(d)}`}
          className="self-center overflow-hidden rounded-2xl bg-surface-container-high"
          style={{ width: tam.ancho, height: tam.alto }}
        >
          <Image
            source={conSesion(d.fotoApi)}
            recyclingKey={d.fotoApi.cacheKey}
            cachePolicy="memory-disk"
            contentFit="cover"
            transition={150}
            onError={alFallar}
            accessibilityLabel={`Foto de ${d.especie} de la cámara del invernadero`}
            style={{ width: '100%', height: '100%' }}
          />
          <View className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2.5 py-1">
            <Text className="text-label-sm text-white">{textoOrigen(d)}</Text>
          </View>
        </Pressable>
      )}
    </View>
  );
}

/** Sin diagnóstico de la cámara: operador y admin pueden pedir una foto a la Raspberry desde aquí. */
function SinFotoDeLaCamara() {
  const { puedeControlar } = usePermisos();
  const dispositivo = useDispositivo();
  const sinRed = useSinRed();
  const online = !sinRed && (dispositivo.data?.online ?? false);
  return (
    <View>
      <Text className="text-body-sm text-on-surface-variant">Todavía no hay foto de la cámara del invernadero.</Text>
      {puedeControlar && <BotonTomarFoto online={online} sinRed={sinRed} puedeControlar />}
    </View>
  );
}

function Detalle({ d, conFoto }: { d: EscaneoPlanta; conFoto: boolean }) {
  const tema = useTema();
  const c = d.condicionesOptimas;
  return (
    <>
      <View>
        <Text className="text-title-md text-on-surface" style={{ fontWeight: '600' }}>
          {d.especie}
          {d.confianzaPct > 0 ? ` · ${d.confianzaPct.toFixed(0)}%` : ''}
        </Text>
        {!!d.nombreCientifico && (
          <Text className="text-body-sm text-on-surface-variant" style={{ fontStyle: 'italic' }}>
            {d.nombreCientifico}
          </Text>
        )}
        {/* Con foto, origen y hora van sobre ella */}
        {!conFoto && <Text className="text-label-sm text-on-surface-variant">{textoOrigen(d)}</Text>}
      </View>

      <Text className="text-body-sm text-on-surface">{d.descripcionSalud}</Text>

      {c && (
        <View className="gap-1 rounded-xl bg-surface-container-low p-2">
          <Text className="text-label-md text-on-surface" style={{ fontWeight: '600' }}>
            Ficha de la especie
          </Text>
          {(
            [
              ['water-percent', 'Humedad del sustrato', c.humedadSustrato],
              ['thermometer', 'Temperatura', c.temperatura],
              ['white-balance-sunny', 'Luz', c.fotoperiodo],
              ['watering-can-outline', 'Riego', c.riegoSugerido],
            ] as const
          ).map(([icono, nombre, valor]) => (
            <View key={nombre} className="flex-row items-center gap-1.5">
              <MaterialCommunityIcons name={icono} size={14} color={tema.onSurfaceVariant} />
              <Text className="flex-1 text-body-sm text-on-surface-variant">
                {nombre}: <Text className="text-on-surface">{valor}</Text>
              </Text>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

/** "45% - 60%" de la ficha → texto para la tarjeta de humedad ("Óptimo para Albahaca: 45% - 60%"). */
export function optimoHumedad(d: EscaneoPlanta | null | undefined): string | undefined {
  const rango = d?.condicionesOptimas?.humedadSustrato;
  return rango ? `Óptimo para ${d!.especie}: ${rango}` : undefined;
}
