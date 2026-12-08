import {
  DiagnosticoCard,
  REVISAR_ULTIMO_MS,
  optimoHumedad,
  useUltimoDiagnosticoCamara,
} from '@/components/inicio/DiagnosticoCard';
import { FilaAccion } from '@/components/inicio/FilaAccion';
import { HistorialCard } from '@/components/inicio/HistorialCard';
import { PrediccionCard } from '@/components/inicio/PrediccionCard';
import { ResumenDeposito } from '@/components/inicio/ResumenDeposito';
import { SugerenciaRiegoCard } from '@/components/inicio/SugerenciaRiegoCard';
import { TarjetaMetrica } from '@/components/inicio/TarjetaMetrica';
import { Columnas } from '@/components/ui/Columnas';
import { ErrorConReintento } from '@/components/ui/Estados';
import { useConfiguracion } from '@/context/ConfiguracionContext';
import { ESPACIO_FINAL_PESTANAS, estiloContenido, useAcomodo } from '@/hooks/useAcomodo';
import { useTema } from '@/hooks/useTema';
import { colores } from '@/theme/tokens';

import { useQuery } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { backendApiEnabled } from '../../../services/backendApi';
import {
  obtenerLecturasBackend,
  ultimoRiego as obtenerUltimoRiego,
} from '../../../services/telemetriaService';
import { formatearFecha, formatearHora } from '../../../utils/formatoFechaHora';
import { textoConUnidad, ultimaHace } from '../../../utils/valoresSensor';

// La Raspberry manda lecturas a la nube cada 30 s (Embebidos/config.py: INTERVALO_ENVIO_S);
// preguntar más seguido solo gasta datos y batería.
const INTERVALO_REFRESCO_MS = 30_000;

/**
 * Inicio: solo datos reales (lecturas, último riego, último diagnóstico, predicción e historial de la API).
 * Sin dato se muestra "—"; nunca valores de ejemplo.
 */
export default function Inicio() {
  const tema = useTema();
  const { config } = useConfiguracion();
  const s = useMemo(() => crearEstilos(tema), [tema]);
  const acomodo = useAcomodo();

  // Las pestañas permanecen montadas: el sondeo solo corre mientras esta pantalla está visible.
  const [enfocada, setEnfocada] = useState(true);
  useFocusEffect(
    useCallback(() => {
      setEnfocada(true);
      return () => setEnfocada(false);
    }, []),
  );
  const intervalo = backendApiEnabled && enfocada ? INTERVALO_REFRESCO_MS : false;

  const lecturasBackend = useQuery({
    queryKey: ['backend', 'lecturas'],
    queryFn: obtenerLecturasBackend,
    enabled: backendApiEnabled,
    refetchInterval: intervalo,
  });

  const riegosBackend = useQuery({
    queryKey: ['backend', 'ultimoRiego'],
    queryFn: () => obtenerUltimoRiego(),
    enabled: backendApiEnabled,
    refetchInterval: intervalo,
  });

  // Mismo query que DiagnosticoCard (solo la cámara del invernadero): de su especie sale el rango óptimo de humedad
  const ultimoDiagnostico = useUltimoDiagnosticoCamara(intervalo === false ? false : REVISAR_ULTIMO_MS);

  if (!backendApiEnabled) {
    return (
      <View style={s.pantalla}>
        <View style={s.mensaje}>
          <Text style={s.titulo}>Configura EXPO_PUBLIC_TELEMETRIA_API_URL para ver los datos del invernadero.</Text>
        </View>
      </View>
    );
  }

  if (lecturasBackend.isLoading || riegosBackend.isLoading) {
    return (
      <View style={s.pantalla}>
        <View style={s.mensaje}>
          <Text style={s.titulo}>Conectando con el Backend…</Text>
        </View>
      </View>
    );
  }

  if (lecturasBackend.isError || riegosBackend.isError) {
    const error = lecturasBackend.error ?? riegosBackend.error;
    return (
      <View style={s.pantalla}>
        <View style={s.mensaje}>
          <ErrorConReintento
            mensaje={error instanceof Error ? error.message : 'No se pudo consultar la API de Telemetría.'}
            intentarDeNuevo={() => {
              void lecturasBackend.refetch();
              void riegosBackend.refetch();
              void ultimoDiagnostico.refetch();
            }}
          />
        </View>
      </View>
    );
  }

  const lecturas = lecturasBackend.data;
  const ultimoRiego = riegosBackend.data ?? undefined;

  // Lectura de más de 5 min: el valor queda "—" y debajo "última hace X"
  const notaVieja = (campo: keyof NonNullable<NonNullable<typeof lecturas>['viejas']>) =>
    ultimaHace(lecturas?.viejas?.[campo]);

  const cuandoRiego = ultimoRiego
    ? `${formatearFecha(ultimoRiego.inicio, config.formatoFecha)} ${formatearHora(ultimoRiego.inicio, config.formatoHora)}`
    : undefined;

  return (
    <View style={s.pantalla}>
      <ScrollView
        contentContainerStyle={estiloContenido(acomodo, { abajo: ESPACIO_FINAL_PESTANAS })}
        showsVerticalScrollIndicator={false}
      >
        {/* Solo aparece si la cámara detectó una especie con otro riego (lo confirma una persona) */}
        <SugerenciaRiegoCard />
        <DiagnosticoCard />

        <Text style={s.titulo}>Telemetría</Text>
        <Text style={s.aviso}>Lecturas reales que manda la Raspberry (se actualizan cada 30 s).</Text>

        {/* En horizontal o tablet: dos columnas */}
        <Columnas>
          <TarjetaMetrica
            icono="water-drop"
            colorIcono={tema.onSecondaryContainer}
            fondoIcono={tema.secondaryContainer}
            etiqueta="Humedad Sustrato"
            valor={textoConUnidad(lecturas?.humedadSuelo, '%')}
            nota={notaVieja('humedadSuelo')}
            detalle={optimoHumedad(ultimoDiagnostico.data)}
          >
            <FilaAccion
              titulo="Último riego"
              subtitulo={
                ultimoRiego
                  ? `${ultimoRiego.volumenMl ? `${ultimoRiego.volumenMl} mL · ` : ''}${cuandoRiego}`
                  : 'Sin riegos registrados'
              }
            />
          </TarjetaMetrica>

          <TarjetaMetrica
            icono="device-thermostat"
            colorIcono={tema.onTertiaryContainer}
            fondoIcono={tema.tertiaryContainer}
            etiqueta="Temperatura Ambiente"
            valor={textoConUnidad(lecturas?.temperatura, ' °C')}
            nota={notaVieja('temperatura')}
          />

          <TarjetaMetrica
            icono="wb-sunny"
            colorIcono={tema.onPrimaryContainer}
            fondoIcono={tema.primaryContainer}
            etiqueta="Radiación Lumínica"
            valor={textoConUnidad(lecturas?.luz, ' lx', 0)}
            nota={notaVieja('luz')}
          />

          <ResumenDeposito
            nivelDeposito={lecturas?.nivelDeposito}
            notaNivel={notaVieja('nivelDeposito')}
            ultimoRiegoMl={ultimoRiego?.volumenMl || undefined}
            ultimoRiegoCuando={cuandoRiego}
          />

          <PrediccionCard />
          <HistorialCard />
        </Columnas>
      </ScrollView>
    </View>
  );
}

const crearEstilos = (tema: (typeof colores)[keyof typeof colores]) =>
  StyleSheet.create({
    pantalla: { flex: 1, backgroundColor: tema.surface },
    mensaje: { padding: 16 },
    titulo: { fontSize: 16, fontWeight: '600', color: tema.onSurface, marginTop: 4 },
    aviso: { fontSize: 12, color: tema.onSurfaceVariant },
  });
