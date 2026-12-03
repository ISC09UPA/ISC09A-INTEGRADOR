
import { CarruselCultivos } from '@/components/inicio/CarruselCultivos';
import { DiagnosticoCard } from '@/components/inicio/DiagnosticoCard';
import { FilaAccion } from '@/components/inicio/FilaAccion';
import { HistorialCard } from '@/components/inicio/HistorialCard';
import { PrediccionCard } from '@/components/inicio/PrediccionCard';
import { ResumenDeposito } from '@/components/inicio/ResumenDeposito';
import { TarjetaMetrica } from '@/components/inicio/TarjetaMetrica';
import {
  LUZ,
  NIVEL_DEPOSITO,
  PLANTAS,
  TEMPERATURA,
} from '@/components/inicio/datos';

import { ErrorConReintento } from '@/components/ui/Estados';
import { useConfiguracion } from '@/context/ConfiguracionContext';
import { useTema } from '@/hooks/useTema';
import { colores } from '@/theme/tokens';

import { useQuery } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { backendApiEnabled } from '../../../services/backendApi';

import {
  obtenerLecturasBackend,
  ultimoRiego as obtenerUltimoRiego,
} from '../../../services/telemetriaService';

import {
  formatearFecha,
  formatearHora,
} from '../../../utils/formatoFechaHora';
import { textoConUnidad, ultimaHace } from '../../../utils/valoresSensor';

// La Raspberry manda lecturas a la nube cada 30 s (Embebidos/config.py: INTERVALO_ENVIO_S);
// preguntar más seguido solo gasta datos y batería.
const INTERVALO_REFRESCO_MS = 30_000;


export default function Inicio() {
  const tema = useTema();
  const { config } = useConfiguracion();

  const s = useMemo(
    () => crearEstilos(tema),
    [tema],
  );

  const [plantaId, setPlantaId] = useState(PLANTAS[0].id);
  const [bomba, setBomba] = useState(false);
  const [ventilador, setVentilador] = useState(false);
  const [leds, setLeds] = useState(true);

  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const planta =
    PLANTAS.find((p) => p.id === plantaId) ?? PLANTAS[0];

  // Las pestañas permanecen montadas:
  // el sondeo solo corre mientras esta pantalla está visible.
  const [enfocada, setEnfocada] = useState(true);

  useFocusEffect(
    useCallback(() => {
      setEnfocada(true);

      return () => setEnfocada(false);
    }, []),
  );

  const intervalo =
    backendApiEnabled && enfocada
      ? INTERVALO_REFRESCO_MS
      : false;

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

  useEffect(
    () => () => {
      if (temporizador.current) {
        clearTimeout(temporizador.current);
      }
    },
    [],
  );

  const estadoApi =
    lecturasBackend.isError || riegosBackend.isError
      ? 'API desconectada'
      : lecturasBackend.isSuccess && riegosBackend.isSuccess
        ? 'API conectada'
        : 'Conectando con API…';

  // Valores a mostrar.
  const lecturas = lecturasBackend.data;
  const ultimoRiego = riegosBackend.data ?? undefined;

  // Sin dato se muestra "—": un 0 inventado se confundiría con "depósito vacío" o "suelo seco"
  const valorHumedad = textoConUnidad(
    backendApiEnabled ? lecturas?.humedadSuelo : planta.humedad,
    '%',
  );

  const valorTemperatura = textoConUnidad(
    backendApiEnabled ? lecturas?.temperatura : TEMPERATURA,
    ' °C',
  );

  const valorLuz = textoConUnidad(
    backendApiEnabled ? lecturas?.luz : LUZ,
    ' lx',
    0,
  );

  // Lectura de más de 5 min: el valor queda "—" y debajo "última hace X"
  const notaVieja = (campo: keyof NonNullable<NonNullable<typeof lecturas>['viejas']>) =>
    backendApiEnabled ? ultimaHace(lecturas?.viejas?.[campo]) : undefined;

  const nivelDeposito = backendApiEnabled
    ? lecturas?.nivelDeposito
    : NIVEL_DEPOSITO;

  const ultimoRiegoMl = backendApiEnabled
    ? ultimoRiego?.volumenMl
    : planta.riegoSugeridoMl;

  const ultimoRiegoCuando = !backendApiEnabled
    ? 'Hoy, 08:30 h'
    : ultimoRiego
      ? `${formatearFecha(ultimoRiego.inicio, config.formatoFecha)} ${formatearHora(
          ultimoRiego.inicio,
          config.formatoHora,
        )}`
      : undefined;

  function regarEnSimulador() {
    if (bomba) return;

    setBomba(true);

    temporizador.current = setTimeout(
      () => setBomba(false),
      3000,
    );
  }

  const colorSwitch = {
    false: tema.surfaceContainerHighest,
    true: tema.primary,
  };

  if (
    backendApiEnabled &&
    (lecturasBackend.isLoading || riegosBackend.isLoading)
  ) {
    return (
      <View style={s.pantalla}>
        <View style={s.mensaje}>
          <Text style={s.titulo}>
            Conectando con el Backend…
          </Text>
        </View>
      </View>
    );
  }

  if (
    backendApiEnabled &&
    (lecturasBackend.isError || riegosBackend.isError)
  ) {
    const error =
      lecturasBackend.error ?? riegosBackend.error;

    return (
      <View style={s.pantalla}>
        <View style={s.mensaje}>
          <ErrorConReintento
            mensaje={
              error instanceof Error
                ? error.message
                : 'No se pudo consultar la API de Telemetría.'
            }
            intentarDeNuevo={() => {
              void lecturasBackend.refetch();
              void riegosBackend.refetch();
            }}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={s.pantalla}>
      <ScrollView
        contentContainerStyle={s.contenido}
        showsVerticalScrollIndicator={false}
      >
        <CarruselCultivos
          plantas={PLANTAS}
          seleccionada={plantaId}
          onSelect={setPlantaId}
        />

        <DiagnosticoCard
          vigorPct={planta.vigorPct}
          descripcion={planta.descripcion}
        />

        <Text style={s.titulo}>
          Telemetría y Accionadores
        </Text>

        {backendApiEnabled && (
          <Text style={s.aviso}>
            {estadoApi} · Información de solo lectura recibida
            desde el sistema embebido.
          </Text>
        )}

        <TarjetaMetrica
          icono="water-drop"
          colorIcono={tema.onSecondaryContainer}
          fondoIcono={tema.secondaryContainer}
          etiqueta="Humedad Sustrato"
          valor={valorHumedad}
          nota={notaVieja('humedadSuelo')}
          detalle={`Óptimo (${planta.humedadOptima[0]}-${planta.humedadOptima[1]}%)`}
        >
          {backendApiEnabled ? (
            <FilaAccion
              titulo="Último riego"
              subtitulo={
                ultimoRiego
                  ? `${ultimoRiego.volumenMl} mL · ${formatearFecha(
                      ultimoRiego.inicio,
                      config.formatoFecha,
                    )} ${formatearHora(
                      ultimoRiego.inicio,
                      config.formatoHora,
                    )}`
                  : 'Sin riegos registrados'
              }
            />
          ) : (
            <FilaAccion
              titulo="Bomba Sumergible"
              subtitulo={
                bomba
                  ? 'Dosificando…'
                  : 'En reposo · Pulso manual'
              }
            >
              <Pressable
                onPress={regarEnSimulador}
                disabled={bomba}
                style={[
                  s.boton,
                  bomba && { opacity: 0.5 },
                ]}
              >
                <Text style={s.botonTexto}>
                  {bomba
                    ? 'Regando…'
                    : `Regar ${planta.riegoSugeridoMl} mL`}
                </Text>
              </Pressable>
            </FilaAccion>
          )}
        </TarjetaMetrica>

        <TarjetaMetrica
          icono="device-thermostat"
          colorIcono={tema.onTertiaryContainer}
          fondoIcono={tema.tertiaryContainer}
          etiqueta="Temperatura Ambiente"
          valor={valorTemperatura}
          nota={notaVieja('temperatura')}
        >
          {!backendApiEnabled && (
            <FilaAccion
              titulo="Ventilador Extractor"
              subtitulo={ventilador ? 'En marcha' : 'Apagado'}
            >
              <Switch
                value={ventilador}
                onValueChange={setVentilador}
                trackColor={colorSwitch}
              />
            </FilaAccion>
          )}
        </TarjetaMetrica>

        <TarjetaMetrica
          icono="wb-sunny"
          colorIcono={tema.onPrimaryContainer}
          fondoIcono={tema.primaryContainer}
          etiqueta="Radiación Lumínica"
          valor={valorLuz}
          nota={notaVieja('luz')}
        >
          {!backendApiEnabled && (
            <FilaAccion
              titulo="Luminaria Espectro Completo"
              subtitulo={leds ? 'Encendida' : 'Apagada'}
            >
              <Switch
                value={leds}
                onValueChange={setLeds}
                trackColor={colorSwitch}
              />
            </FilaAccion>
          )}
        </TarjetaMetrica>

        <ResumenDeposito
          nivelDeposito={nivelDeposito}
          notaNivel={notaVieja('nivelDeposito')}
          ultimoRiegoMl={ultimoRiegoMl}
          ultimoRiegoCuando={ultimoRiegoCuando}
        />

        {backendApiEnabled && (
          <>
            <PrediccionCard />
            <HistorialCard />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const crearEstilos = (
  tema: (typeof colores)[keyof typeof colores],
) =>
  StyleSheet.create({
    pantalla: {
      flex: 1,
      backgroundColor: tema.surface,
    },
    contenido: {
      padding: 16,
      paddingBottom: 32,
      gap: 12,
    },
    mensaje: {
      padding: 16,
    },
    titulo: {
      fontSize: 16,
      fontWeight: '600',
      color: tema.onSurface,
      marginTop: 4,
    },
    aviso: {
      fontSize: 12,
      color: tema.onSurfaceVariant,
    },
    boton: {
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: tema.secondary,
    },
    botonTexto: {
      fontSize: 11,
      fontWeight: '500',
      color: tema.onSecondary,
    },
  });
