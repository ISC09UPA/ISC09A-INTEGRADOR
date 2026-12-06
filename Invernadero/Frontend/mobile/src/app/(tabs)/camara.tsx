import { BotonRegar } from '@/components/BotonRegar';
import { BotonTomarFoto } from '@/components/BotonTomarFoto';
import { Confirmar } from '@/components/Confirmar';
import { FichaDiagnostico } from '@/components/diagnostico/FichaDiagnostico';
import { FilaDiagnostico } from '@/components/diagnostico/FilaDiagnostico';
import { LiveFeed } from '@/components/LiveFeed';
import { Boton } from '@/components/ui/Botones';
import { Card } from '@/components/ui/Card';
import { Columnas } from '@/components/ui/Columnas';
import { ErrorConReintento, Vacio } from '@/components/ui/Estados';
import { ESPACIO_FINAL_PESTANAS, estiloContenido, tamanoCaptura, useAcomodo } from '@/hooks/useAcomodo';
import {
  useActuador,
  useDispositivo,
  useRegarAhora,
} from '@/hooks/useTelemetria';
import { usePermisos } from '@/hooks/usePermisos';
import { useTema } from '@/hooks/useTema';
import { escaneosService } from '@/services';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ExpoImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  Alert,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { MENSAJE_EN_COLA, MENSAJE_SIN_RED, enviarOEncolar, useSinRed } from '../../../services/offline';
import { useSesion } from '../../../store/useSesionStore';
import type { EscaneoPlanta } from '../../../types';
import { urlImagenSegura } from '../../../utils/formato';
import { hapticoExito, hapticoToque } from '../../../utils/haptico';
import { MENSAJE_PARO, MENSAJE_SIN_PERMISO } from '../../../utils/permisos';

type Modo = 'vivo' | 'identificar';

/** Zona con la que se registra el riego manual (la Raspberry riega una sola maceta). */
const ZONA_RIEGO = 'principal';

export default function Camara() {
  const dispositivo = useDispositivo();
  const actuador = useActuador();
  const acomodo = useAcomodo();
  const regar = useRegarAhora();
  const qc = useQueryClient();
  const { usuario } = useSesion();

  // Sin red del teléfono el estado guardado puede decir "en línea": las órdenes no se mandan (ni se encolan)
  const sinRed = useSinRed();
  const online = !sinRed && (dispositivo.data?.online ?? false);
  // Operador y admin controlan; el visitante solo ve el estado
  const { puedeControlar, puedeAjustar } = usePermisos();

  const tema = useTema();

  const [modo, setModo] = useState<Modo>('vivo');
  // Ventilar 10 s: 'aplicando' mientras la Raspberry contesta, 'ventilando' los 10 s
  const [ventilando, setVentilando] = useState<'aplicando' | 'ventilando' | null>(null);
  const [cambiandoLampara, setCambiandoLampara] = useState(false);

  // Después de un paro, regar/ventilador/lámpara quedan bloqueados para el operador hasta que un admin reanuda
  const paroActivo = dispositivo.data?.paroEmergencia === true;
  const bloqueadoPorParo = paroActivo && !puedeAjustar;
  const [confirmarParo, setConfirmarParo] = useState(false);
  const [confirmarReanudar, setConfirmarReanudar] = useState(false);

  /** Paro de emergencia (operador y admin) o reanudar = modo automático activo (solo admin). */
  function mandarActuador(tipo: 'emergencia' | 'modoAuto', titulo: string) {
    hapticoToque();
    void actuador
      .mutateAsync({ tipo, valor: true })
      .then(() => hapticoExito())
      .catch((error) =>
        Alert.alert(titulo, error instanceof Error ? error.message : 'Ocurrió un error inesperado.'),
      );
  }

  const lampara = dispositivo.data?.leds ?? null;
  const lamparaAuto = dispositivo.data?.lamparaAuto ?? null;

  /** true/false prende o apaga; null la regresa a automático (por luz). */
  function controlarLampara(valor: boolean | null) {
    if (cambiandoLampara) return;
    hapticoToque();
    setCambiandoLampara(true);
    void actuador
      .mutateAsync({ tipo: 'lampara', valor })
      .then(() => hapticoExito())
      .catch((error) =>
        Alert.alert(
          'No se pudo controlar la lámpara',
          error instanceof Error ? error.message : 'Ocurrió un error inesperado.',
        ),
      )
      .finally(() => setCambiandoLampara(false));
  }
  const [escaneoEnCurso, setEscaneoEnCurso] = useState(false);
  const [anchoCaptura, setAnchoCaptura] = useState(0);
  const captura = tamanoCaptura(anchoCaptura, acomodo.alto);
  const [resultado, setResultado] = useState<EscaneoPlanta | null>(null);

  // Solo la foto que el usuario acaba de tomar; sin foto, el área de captura queda vacía (nada de imágenes de ejemplo)
  const imagenResultado = urlImagenSegura(resultado?.imagenUrl);

  const escaneos = useQuery({
    queryKey: ['escaneos'],
    queryFn: () => escaneosService.listarEscaneos(),
  });

  // Abre la cámara nativa del dispositivo y devuelve la fotografía.
  async function tomarFotografia(): Promise<string | null> {
    const permiso = await ExpoImagePicker.requestCameraPermissionsAsync();

    if (!permiso.granted) {
      Alert.alert(
        'Permiso de cámara',
        'Activa el permiso de cámara para poder escanear plantas.',
        [
          { text: 'Cancelar', style: 'cancel' },
          {
            text: 'Abrir ajustes',
            onPress: () => void Linking.openSettings(),
          },
        ],
      );

      return null;
    }

    const resultado = await ExpoImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsEditing: false,
    });

    if (resultado.canceled) {
      return null;
    }

    return resultado.assets[0]?.uri ?? null;
  }

  // Abre la galería y devuelve la fotografía seleccionada.
  async function seleccionarFotografia(): Promise<string | null> {
    const resultado = await ExpoImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
      allowsEditing: false,
    });

    if (resultado.canceled) {
      return null;
    }

    return resultado.assets[0]?.uri ?? null;
  }

  // Obtiene la fotografía y solicita su identificación.
  async function identificar(desdeGaleria: boolean) {
    if (escaneoEnCurso) return;

    hapticoToque();

    let uri: string | null = null;

    try {
      uri = desdeGaleria
        ? await seleccionarFotografia()
        : await tomarFotografia();
    } catch (error) {
      Alert.alert(
        'Error al abrir la cámara',
        error instanceof Error
          ? error.message
          : 'No se pudo acceder a la cámara o galería.',
      );

      return;
    }

    // Si el usuario cancela o no se obtiene una imagen, no se envía nada.
    if (!uri) return;

    setEscaneoEnCurso(true);

    try {
      // Sin conexión la foto se guarda y se identifica sola al volver la red (aparece en el historial)
      const envio = await enviarOEncolar({ tipo: 'identificar_foto', datos: { archivo: uri } }, (llave) =>
        escaneosService.identificarPlanta(uri, llave),
      );
      if (envio.estado === 'en_cola') {
        hapticoExito();
        Alert.alert('Foto guardada', MENSAJE_EN_COLA.identificar_foto);
        return;
      }
      const respuesta = envio.respuesta;

      setResultado(respuesta);

      void qc.invalidateQueries({
        queryKey: ['escaneos'],
      });

      hapticoExito();
    } catch (error) {
      Alert.alert(
        'No se pudo identificar la planta',
        error instanceof Error
          ? error.message
          : 'Ocurrió un error inesperado.',
      );
    } finally {
      setEscaneoEnCurso(false);
    }
  }

  return (
    <View className="flex-1 bg-surface">
      {/* Selector de modos (mismo ancho y márgenes que el contenido) */}
      <View style={estiloContenido(acomodo, { arriba: 0, abajo: 0 })}>
        <View className="flex-row rounded-xl bg-surface-container p-1">
          {(['vivo', 'identificar'] as Modo[]).map((m) => {
            const activo = modo === m;

            return (
              <Pressable
                key={m}
                onPress={() => {
                  hapticoToque();
                  setModo(m);
                }}
                className="min-h-[40px] flex-1 items-center justify-center rounded-lg py-2"
                style={
                  activo
                    ? {
                        backgroundColor: tema.surfaceContainerLowest,
                        shadowColor: '#000',
                        shadowOpacity: 0.08,
                        shadowRadius: 3,
                        shadowOffset: { width: 0, height: 1 },
                        elevation: 1,
                      }
                    : undefined
                }
                accessibilityRole="button"
                accessibilityState={{ selected: activo }}
              >
                <Text
                  className="text-label-lg font-semibold"
                  style={{ color: activo ? tema.primary : tema.onSurfaceVariant }}
                >
                  {m === 'vivo' ? 'En vivo' : 'Identificar'}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <ScrollView
        // El botón del micrófono sobresale de la barra: margen extra para no tapar los botones
        contentContainerStyle={estiloContenido(acomodo, { arriba: 12, abajo: ESPACIO_FINAL_PESTANAS })}
        showsVerticalScrollIndicator={false}
      >
        {/* En horizontal o tablet: foto a la izquierda y controles a la derecha */}
        <Columnas>
          {modo === 'vivo' ? (
            [
              <View key="foto">
                <LiveFeed online={online} />
                <BotonTomarFoto online={online} sinRed={sinRed} puedeControlar={puedeControlar} />
              </View>,

              /* Controles manuales */
              <Card key="controles" className="gap-2">
                <Text
                  className="text-title-sm text-on-surface"
                  style={{ fontWeight: '600' }}
                >
                  Control manual remoto
                </Text>

                {paroActivo && (
                  <View className="gap-2 rounded-xl bg-error-container p-3" accessibilityLiveRegion="polite">
                    <View className="flex-row items-center gap-2">
                      <MaterialIcons name="report" size={20} color={tema.onErrorContainer} />
                      <Text className="flex-1 text-body-sm text-on-error-container" style={{ fontWeight: '600' }}>
                        {puedeAjustar ? 'Paro de emergencia activo: todo está detenido.' : MENSAJE_PARO}
                      </Text>
                    </View>
                    {puedeAjustar && (
                      <Boton
                        texto="Reanudar (riego automático)"
                        onPress={() => setConfirmarReanudar(true)}
                        deshabilitado={!online || actuador.isPending}
                      />
                    )}
                  </View>
                )}

                <View className="flex-row gap-2">
                  <BotonRegar
                    regar={regar}
                    plantaId={ZONA_RIEGO}
                    operador={usuario?.nombre ?? 'Operador'}
                    deshabilitado={!online || !puedeControlar || bloqueadoPorParo}
                    className="flex-1"
                  />

                  <Boton
                    texto={ventilando === 'aplicando' ? 'Aplicando…' : ventilando ? 'Ventilando…' : 'Ventilar 10 s'}
                    onPress={() => {
                      if (ventilando) return;

                      hapticoToque();
                      setVentilando('aplicando');

                      void actuador
                        .mutateAsync({
                          tipo: 'ventilador',
                          valor: true,
                        })
                        .then(() => {
                          setVentilando('ventilando');
                          return new Promise((res) =>
                            setTimeout(res, 10_000),
                          );
                        })
                        .then(() =>
                          actuador.mutateAsync({
                            tipo: 'ventilador',
                            valor: null,
                          }),
                        )
                        .then(() => hapticoExito())
                        .catch((error) =>
                          Alert.alert(
                            'No se pudo controlar el ventilador',
                            error instanceof Error
                              ? error.message
                              : 'Ocurrió un error inesperado.',
                          ),
                        )
                        .finally(() => setVentilando(null));
                    }}
                    deshabilitado={!online || !puedeControlar || bloqueadoPorParo || ventilando !== null}
                    variante="secundario"
                    className="flex-1"
                  />
                </View>

                {/* Lámpara (relé 3): prender/apagar a mano o regresarla a automático por luz */}
                <View className="flex-row items-center gap-2">
                  <Boton
                    texto={
                      cambiandoLampara
                        ? 'Aplicando…'
                        : lampara
                          ? 'Apagar lámpara'
                          : 'Encender lámpara'
                    }
                    onPress={() => controlarLampara(!lampara)}
                    deshabilitado={!online || !puedeControlar || bloqueadoPorParo || cambiandoLampara}
                    variante="secundario"
                    className="flex-1"
                  />
                  <Boton
                    texto="Lámpara auto"
                    onPress={() => controlarLampara(null)}
                    deshabilitado={!online || !puedeControlar || bloqueadoPorParo || cambiandoLampara || lamparaAuto === true}
                    variante="secundario"
                    className="flex-1"
                  />
                </View>

                <Boton
                  texto="Paro de emergencia"
                  variante="peligroso"
                  onPress={() => setConfirmarParo(true)}
                  deshabilitado={!online || !puedeControlar || actuador.isPending}
                />

                {/* Estado real que reportó la Raspberry ("—" si no contestó) */}
                <View className="flex-row flex-wrap gap-x-3 gap-y-1">
                  {(
                    [
                      ['water-pump', 'Bomba', 'a', dispositivo.data?.bomba ?? null, null],
                      ['fan', 'Ventilador', 'o', dispositivo.data?.ventilador ?? null, null],
                      ['lightbulb-outline', 'Lámpara', 'a', lampara, lamparaAuto],
                    ] as const
                  ).map(([icono, nombre, genero, encendido, auto]) => (
                    <View key={nombre} className="flex-row items-center gap-1">
                      <MaterialCommunityIcons
                        name={icono}
                        size={14}
                        color={encendido ? tema.primary : tema.onSurfaceVariant}
                      />
                      <Text className="text-[11px] text-on-surface-variant">
                        {nombre}:{' '}
                        {encendido === null ? '—' : `${encendido ? 'encendid' : 'apagad'}${genero}`}
                        {auto === null ? '' : auto ? ' (auto)' : ' (manual)'}
                      </Text>
                    </View>
                  ))}
                </View>

                {regar.error && (
                  <Text className="text-[11px] text-error">
                    {regar.error.message}
                  </Text>
                )}

                {sinRed ? (
                  <Text className="text-[11px] text-on-surface-variant">{MENSAJE_SIN_RED}.</Text>
                ) : (
                  !online && (
                    <Text className="text-[11px] text-on-surface-variant">
                      RPi Offline: los controles manuales están deshabilitados
                      hasta la reconexión.
                    </Text>
                  )
                )}

                {!puedeControlar && (
                  <Text className="text-[11px] text-on-surface-variant">
                    {MENSAJE_SIN_PERMISO} para usar el control manual.
                  </Text>
                )}
              </Card>,
            ]
          ) : (
            [
              <View key="captura">
                {/* Modo identificar */}
                <Card className="flex-row items-center justify-between py-2.5">
                  <View className="flex-1 flex-row items-center gap-2">
                    <MaterialCommunityIcons
                      name="brain"
                      size={18}
                      color={tema.primary}
                    />
                    <Text className="flex-1 text-label-md text-on-surface">
                      Azure Custom Vision · especie y estado
                    </Text>
                  </View>
                </Card>

                {/*
                  Área de captura 4:3. El tamaño sale del ancho medido y del alto de la pantalla (en horizontal no
                  pasa de ~45 %), y los botones van debajo, no encima: nunca se cortan ni se meten bajo las pestañas.
                */}
                <View className="mt-2" onLayout={(e) => setAnchoCaptura(e.nativeEvent.layout.width)} testID="contenedor-captura">
                  {anchoCaptura > 0 && (
                    <View
                      className="relative self-center overflow-hidden rounded-2xl bg-surface-container-highest"
                      style={{ width: captura.ancho, height: captura.alto }}
                      testID="area-captura"
                    >
                      {imagenResultado && (
                        <Image
                          source={{ uri: imagenResultado }}
                          style={{ width: '100%', height: '100%' }}
                          contentFit="cover"
                        />
                      )}

                      <View className="pointer-events-none absolute inset-0 items-center justify-center">
                        <View
                          className="items-center justify-center"
                          style={{ width: captura.alto * 0.7, height: captura.alto * 0.7 }}
                        >
                          <View className="absolute inset-0 rounded-2xl border-[3px] border-primary-fixed/80" />

                          {escaneoEnCurso && (
                            <View
                              className="h-0.5 rounded-full bg-primary-fixed"
                              style={{ width: '80%', shadowColor: tema.primaryFixed, shadowRadius: 12 }}
                            />
                          )}
                        </View>
                      </View>
                    </View>
                  )}
                </View>

                {/* Galería, tomar foto y flash: debajo de la foto, completos en vertical y horizontal */}
                <View className="mt-2 flex-row items-center justify-around px-4" testID="barra-captura">
                  <Pressable
                    onPress={() => void identificar(true)}
                    disabled={escaneoEnCurso}
                    className="items-center gap-1"
                    accessibilityRole="button"
                    accessibilityLabel="Elegir de la galería"
                  >
                    <View className="h-11 w-11 items-center justify-center rounded-full bg-surface-container-high">
                      <MaterialCommunityIcons name="image-multiple" size={22} color={tema.onSurfaceVariant} />
                    </View>
                    <Text className="text-label-sm text-on-surface-variant">Galería</Text>
                  </Pressable>

                  {/* Botón que abre la cámara nativa */}
                  <Pressable
                    onPress={() => void identificar(false)}
                    disabled={escaneoEnCurso}
                    className="items-center active:scale-90"
                    accessibilityRole="button"
                    accessibilityLabel="Abrir cámara y capturar fotografía"
                  >
                    <View
                      className="items-center justify-center rounded-full bg-primary-container p-1"
                      style={{ width: 72, height: 72 }}
                    >
                      <View className="h-[60px] w-[60px] items-center justify-center rounded-full bg-primary">
                        <MaterialCommunityIcons name="camera" size={30} color={tema.onPrimary} />
                      </View>
                    </View>
                  </Pressable>

                  <View className="items-center gap-1">
                    <View className="h-11 w-11 items-center justify-center rounded-full bg-surface-container-high">
                      <MaterialCommunityIcons name="flash-auto" size={22} color={tema.onSurfaceVariant} />
                    </View>
                    <Text className="text-label-sm text-on-surface-variant">Flash</Text>
                  </View>
                </View>

                {escaneoEnCurso && (
                  <Card className="mt-2 items-center">
                    <Text className="text-body-md text-on-surface-variant">
                      Analizando con Azure AI…
                    </Text>
                  </Card>
                )}

                {/* Resultado de identificación */}
                {resultado && !escaneoEnCurso && (
                  <View className="mt-2">
                    <FichaDiagnostico escaneo={resultado} />
                  </View>
                )}
              </View>,

              /* Historial de escaneos */
              <View key="historial">
                <View className="flex-row items-center justify-between gap-2 px-1">
                  <View className="flex-1 flex-row items-center gap-1.5">
                    <MaterialIcons name="history" size={20} color={tema.primary} />
                    <Text className="flex-1 text-title-md text-on-surface">Historial de diagnósticos</Text>
                  </View>
                  {(escaneos.data ?? []).length > 0 && (
                    <Pressable
                      onPress={() => router.push('/diagnosticos')}
                      className="min-h-[44px] justify-center px-2"
                      accessibilityRole="button"
                      accessibilityLabel="Ver todo el historial de diagnósticos"
                    >
                      <Text className="text-label-lg text-primary" style={{ fontWeight: '600' }}>
                        Ver todo
                      </Text>
                    </Pressable>
                  )}
                </View>

                <View className="mt-2 gap-2">
                  {(escaneos.data ?? []).map((s) => (
                    <FilaDiagnostico key={s.id} escaneo={s} />
                  ))}

                  {escaneos.isError && (
                    <ErrorConReintento mensaje={escaneos.error.message} intentarDeNuevo={() => void escaneos.refetch()} />
                  )}

                  {escaneos.isSuccess && escaneos.data.length === 0 && (
                    <Vacio
                      titulo="Sin diagnósticos aún"
                      descripcion="Toma una foto para identificar tu primera planta."
                    />
                  )}
                </View>
              </View>,
            ]
          )}
        </Columnas>
      </ScrollView>

      <Confirmar
        visible={confirmarParo}
        titulo="Paro de emergencia"
        descripcion={`Se apagan bomba, ventilador y lámpara y se pausa el riego automático.${puedeAjustar ? '' : ' Solo un administrador podrá reanudar.'}`}
        textoConfirmar="Detener todo"
        peligroso
        onCancelar={() => setConfirmarParo(false)}
        onConfirmar={() => {
          setConfirmarParo(false);
          mandarActuador('emergencia', 'No se pudo hacer el paro de emergencia');
        }}
      />

      <Confirmar
        visible={confirmarReanudar}
        titulo="Reanudar"
        descripcion="Se quita el paro de emergencia y vuelve el riego automático. ¿Continuar?"
        textoConfirmar="Reanudar"
        onCancelar={() => setConfirmarReanudar(false)}
        onConfirmar={() => {
          setConfirmarReanudar(false);
          mandarActuador('modoAuto', 'No se pudo reanudar');
        }}
      />

    </View>
  );
}
