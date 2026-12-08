import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import Vidrio from '@/components/ui/Vidrio';
import SelectorFoto from '@/components/auth/SelectorFoto';
import { useAuth } from '@/context/AuthContext';
import { mensajeError } from '@/api/errores';
import client from '@/api/client';
import { modoVista } from '@/constants/demo';
import { colors, font, pastel, radius } from '@/constants/tokens';
import type { FotoAdjunto } from '@/types';

type Medidas = {
  ancho: number;
  alto: number;
  margen: number;
  anchoContenido: number;
  espacio: number;
  compacto: boolean;
};

function crearEstilos({ ancho, alto, margen, anchoContenido, espacio, compacto }: Medidas) {
  const tamanoTitulo = compacto ? 26 : ancho >= 700 ? 32 : 30;

  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: '#F6FAF7' },
    fondo: StyleSheet.absoluteFill,
    blob: { position: 'absolute', borderRadius: radius.pill },
    blobMenta: {
      width: '62%', aspectRatio: 1, top: -margen * 4, right: -margen * 3,
      backgroundColor: pastel.menta,
    },
    blobLavanda: {
      width: '50%', aspectRatio: 1, top: alto * 0.18, left: -margen * 4,
      backgroundColor: pastel.lavanda,
    },
    blobCielo: {
      width: '46%', aspectRatio: 1, bottom: alto * 0.06, right: -margen * 3,
      backgroundColor: pastel.cielo,
    },
    blobDurazno: {
      width: '32%', aspectRatio: 1, bottom: alto * 0.28, left: margen,
      backgroundColor: pastel.durazno, opacity: 0.5,
    },
    contenido: {
      flexGrow: 1, alignItems: 'center', gap: espacio,
      justifyContent: alto >= 720 ? 'space-between' : 'flex-start',
      paddingHorizontal: margen, paddingTop: alto >= 720 ? 12 : 20, paddingBottom: alto >= 720 ? 24 : 28,
    },
    barra: {
      width: anchoContenido,
      flexDirection: 'row', alignItems: 'center', gap: compacto ? 8 : 12,
      paddingHorizontal: compacto ? 12 : 16, paddingVertical: 12, borderRadius: radius.lg,
    },
    logo: {
      width: compacto ? 38 : 44, height: compacto ? 38 : 44,
      borderRadius: compacto ? 12 : 14, backgroundColor: pastel.menta,
      alignItems: 'center', justifyContent: 'center',
    },
    identidad: { flex: 1, gap: 1 },
    app: { fontFamily: font.bold, fontSize: compacto ? 15 : 17, color: colors.texto },
    appSub: { fontFamily: font.regular, fontSize: compacto ? 10 : 11, color: colors.textoSuave },
    estado: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      paddingHorizontal: compacto ? 8 : 10, paddingVertical: 6, borderRadius: radius.pill,
    },
    punto: { width: 7, height: 7, borderRadius: radius.pill, backgroundColor: colors.disponible },
    estadoTexto: { fontFamily: font.medium, fontSize: compacto ? 9 : 10, color: colors.verdeOscuro },
    intro: { width: anchoContenido, gap: compacto ? 6 : 8 },
    etiqueta: {
      fontFamily: font.medium, fontSize: compacto ? 10 : 11,
      letterSpacing: 1.6, color: colors.disponible,
    },
    titulo: {
      fontFamily: font.bold, fontSize: tamanoTitulo,
      lineHeight: Math.round(tamanoTitulo * 1.18), color: colors.texto,
    },
    subtitulo: {
      fontFamily: font.regular, fontSize: compacto ? 13 : 14,
      lineHeight: compacto ? 19 : 21, color: colors.textoSuave,
    },
    tarjeta: {
      width: anchoContenido, padding: compacto ? 14 : 18,
      gap: compacto ? 12 : 16, borderRadius: radius.lg,
    },
    tarjetaCabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    tarjetaTitulo: { fontFamily: font.bold, fontSize: compacto ? 18 : 19, color: colors.texto },
    campos: { width: '100%', gap: compacto ? 10 : 12 },
    etiquetaCampo: { fontFamily: font.medium, fontSize: 13, color: colors.textoSuave, marginLeft: 2 },
    campo: {
      flexDirection: 'row', alignItems: 'center', gap: compacto ? 8 : 10,
      minHeight: compacto ? 46 : 52, paddingHorizontal: compacto ? 12 : 14,
      borderRadius: radius.md,
    },
    campoEnfocado: { borderColor: colors.disponible, shadowOpacity: 0.16 },
    input: {
      flex: 1, fontFamily: font.regular, fontSize: compacto ? 14 : 15,
      color: colors.texto, paddingVertical: 0,
    },
    error: {
      flexDirection: 'row', alignItems: 'flex-start', gap: 8,
      padding: 12, borderRadius: radius.md, marginTop: 2,
    },
    errorTexto: { flex: 1, fontFamily: font.regular, fontSize: 13, lineHeight: 18, color: colors.alerta },
    aviso: {
      flexDirection: 'row', alignItems: 'flex-start', gap: 8,
      padding: 12, borderRadius: radius.md,
    },
    avisoTexto: { flex: 1, fontFamily: font.regular, fontSize: 13, lineHeight: 18, color: colors.verdeOscuro },
    boton: { marginTop: 6, borderRadius: radius.lg },
    botonVidrio: {
      minHeight: compacto ? 48 : 52, flexDirection: 'row', alignItems: 'center',
      justifyContent: 'center', gap: 10, borderRadius: radius.lg,
    },
    botonPresionado: { transform: [{ scale: 0.985 }] },
    botonTexto: { fontFamily: font.bold, fontSize: compacto ? 15 : 16, color: colors.verdeOscuro },
    botonSecundario: { borderRadius: radius.lg },
    botonVidrioSecundario: {
      minHeight: compacto ? 46 : 50, flexDirection: 'row', alignItems: 'center',
      justifyContent: 'center', gap: 10, borderRadius: radius.lg,
    },
    facial: { width: '100%', gap: compacto ? 8 : 12, marginTop: 4 },
    facialTitulo: { fontFamily: font.bold, fontSize: compacto ? 15 : 16, color: colors.texto },
    facialTexto: {
      fontFamily: font.regular, fontSize: compacto ? 11 : 12,
      lineHeight: compacto ? 16 : 18, color: colors.textoSuave,
    },
    botonIcono: {
      width: compacto ? 24 : 26, height: compacto ? 24 : 26, borderRadius: radius.pill,
      backgroundColor: colors.verdeOscuro, alignItems: 'center', justifyContent: 'center',
    },
    registro: { width: anchoContenido, alignItems: 'center', paddingVertical: 4 },
    registroTexto: {
      fontFamily: font.regular, fontSize: compacto ? 12 : 13,
      textAlign: 'center', color: colors.textoSuave,
    },
    registroEnlace: { fontFamily: font.bold, color: colors.verdeOscuro },
    registroPresionado: { transform: [{ scale: 0.98 }] },
    beneficios: { width: anchoContenido, flexDirection: 'row', gap: compacto ? 6 : 8 },
    beneficio: {
      flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
      gap: compacto ? 4 : 6, paddingVertical: compacto ? 8 : 10, borderRadius: radius.pill,
    },
    beneficioTexto: {
      fontFamily: font.medium, fontSize: compacto ? 10 : 11, color: colors.verdeOscuro,
    },
  });
}

export default function Login() {
  const { iniciarSesion, iniciarSesionFacial, iniciarSesionFacialConLocker, avisoSesion, limpiarAviso } = useAuth();
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const claveRef = useRef<TextInputInstance>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [modoFacial, setModoFacial] = useState(false);
  const [usarCamaraLocker, setUsarCamaraLocker] = useState(false);
  const [codigoLocker, setCodigoLocker] = useState('L-01');
  const [foto, setFoto] = useState<FotoAdjunto | null>(null);
  const [cargandoFacial, setCargandoFacial] = useState(false);
  const [verClave, setVerClave] = useState(false);
  const [campoActivo, setCampoActivo] = useState<'correo' | 'clave' | null>(null);
  const [servidor, setServidor] = useState<'comprobando' | 'ok' | 'sin-conexion'>(
    modoVista ? 'ok' : 'comprobando',
  );

  // Estado real del backend (no un texto fijo): se consulta /api/salud cada 15 s.
  useEffect(() => {
    if (modoVista) return;
    let activo = true;
    const comprobar = () => client.get('/api/salud', { timeout: 4000 })
      .then(() => activo && setServidor('ok'))
      .catch(() => activo && setServidor('sin-conexion'));
    void comprobar();
    const intervalo = setInterval(comprobar, 15000);
    return () => { activo = false; clearInterval(intervalo); };
  }, []);

  const margen = width < 360 ? 14 : width < 700 ? 20 : 32;
  const anchoContenido = Math.min(width - margen * 2, 460);
  const espacio = height < 680 ? 14 : height > 900 ? 20 : 18;
  const compacto = width < 360;
  const icono = compacto ? 16 : 18;
  const iconoPequeno = compacto ? 14 : 15;

  const s = useMemo(
    () => crearEstilos({ ancho: width, alto: height, margen, anchoContenido, espacio, compacto }),
    [width, height, margen, anchoContenido, espacio, compacto],
  );

  const entrar = async () => {
    setError('');
    limpiarAviso();
    setCargando(true);
    try {
      await iniciarSesion(email.trim(), password);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setCargando(false);
    }
  };

  const entrarConRostro = async () => {
    if (usarCamaraLocker) {
      const codigo = codigoLocker.trim();
      if (!codigo) {
        setError('Indica el código del locker (ej. L-01).');
        return;
      }
      setError('');
      limpiarAviso();
      setCargandoFacial(true);
      try {
        await iniciarSesionFacialConLocker(codigo);
      } catch (e) {
        setError(mensajeError(e, 'No se pudo validar tu rostro con la cámara del locker.'));
      } finally {
        setCargandoFacial(false);
      }
      return;
    }
    if (!foto) {
      setError('Toma o selecciona una fotografía para validar tu rostro.');
      return;
    }
    setError('');
    limpiarAviso();
    setCargandoFacial(true);
    try {
      await iniciarSesionFacial(foto);
    } catch (e) {
      setError(mensajeError(e, 'No se pudo validar tu rostro.'));
    } finally {
      setCargandoFacial(false);
    }
  };

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.fondo} pointerEvents="none">
        <View style={[s.blob, s.blobMenta]} />
        <View style={[s.blob, s.blobLavanda]} />
        <View style={[s.blob, s.blobCielo]} />
        <View style={[s.blob, s.blobDurazno]} />
      </View>

      <ScrollView
        contentContainerStyle={s.contenido}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Vidrio style={s.barra} tinte={colors.superficie} estilo="clear">
          <View style={s.logo}>
            <Feather name="lock" size={icono} color={colors.verdeOscuro} />
          </View>
          <View style={s.identidad}>
            <Text style={s.app}>Sorpresa</Text>
            <Text style={s.appSub}>Lockers inteligentes</Text>
          </View>
          <Vidrio
            style={s.estado}
            tinte={servidor === 'sin-conexion' ? pastel.rosa : servidor === 'ok' ? pastel.menta : pastel.cielo}
            estilo="clear"
          >
            <View style={[s.punto, servidor !== 'ok' && {
              backgroundColor: servidor === 'sin-conexion' ? colors.alerta : colors.textoSuave,
            }]} />
            <Text style={s.estadoTexto} testID="estado-servidor">
              {modoVista ? 'Demostración' : servidor === 'ok' ? 'En línea' : servidor === 'sin-conexion' ? 'Sin conexión' : 'Conectando…'}
            </Text>
          </Vidrio>
        </Vidrio>

        <View style={s.intro}>
          <Text style={s.etiqueta}>UN ACCESO TRANQUILO</Text>
          <Text style={s.titulo}>
            Bienvenido{'\n'}de nuevo
          </Text>
          <Text style={s.subtitulo}>
            Guarda o recoge tus objetos en segundos, sin complicaciones.
          </Text>
        </View>

        <Vidrio style={s.tarjeta} tinte={colors.superficie}>
          <View style={s.tarjetaCabecera}>
            <Text style={s.tarjetaTitulo}>Inicia sesión</Text>
            <Feather name="shield" size={icono} color={colors.textoSuave} />
          </View>

          <View style={s.campos}>
            <Text style={s.etiquetaCampo}>Correo</Text>
            <Vidrio
              style={[s.campo, campoActivo === 'correo' && s.campoEnfocado]}
              tinte={colors.superficie}
              estilo="clear"
            >
              <Feather name="mail" size={icono} color={colors.textoSuave} />
              <TextInput
                style={s.input}
                placeholder="tu@correo.com"
                placeholderTextColor={colors.textoSuave}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                returnKeyType="next"
                value={email}
                onChangeText={setEmail}
                onFocus={() => setCampoActivo('correo')}
                onBlur={() => setCampoActivo(null)}
                onSubmitEditing={() => claveRef.current?.focus()}
              />
            </Vidrio>

            <Text style={s.etiquetaCampo}>Contraseña</Text>
            <Vidrio
              style={[s.campo, campoActivo === 'clave' && s.campoEnfocado]}
              tinte={colors.superficie}
              estilo="clear"
            >
              <Feather name="lock" size={icono} color={colors.textoSuave} />
              <TextInput
                ref={claveRef}
                style={s.input}
                placeholder="Tu contraseña"
                placeholderTextColor={colors.textoSuave}
                secureTextEntry={!verClave}
                autoCapitalize="none"
                autoComplete="current-password"
                returnKeyType="go"
                value={password}
                onChangeText={setPassword}
                onFocus={() => setCampoActivo('clave')}
                onBlur={() => setCampoActivo(null)}
                onSubmitEditing={entrar}
              />
              <Pressable
                onPress={() => setVerClave((visible) => !visible)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={verClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                <Feather
                  name={verClave ? 'eye-off' : 'eye'}
                  size={icono}
                  color={colors.textoSuave}
                />
              </Pressable>
            </Vidrio>

            {!!avisoSesion && (
              <Vidrio style={s.aviso} tinte={pastel.cielo} estilo="clear">
                <Feather name="info" size={icono} color={colors.verdeOscuro} />
                <Text style={s.avisoTexto}>{avisoSesion}</Text>
              </Vidrio>
            )}

            {!!error && (
              <Vidrio style={s.error} tinte={pastel.rosa} estilo="clear">
                <Feather name="alert-circle" size={icono} color={colors.alerta} />
                <Text style={s.errorTexto}>{error}</Text>
              </Vidrio>
            )}

            <Pressable
              disabled={cargando}
              onPress={entrar}
              accessibilityRole="button"
              style={({ pressed }) => [s.boton, pressed && !cargando && s.botonPresionado]}
            >
              <Vidrio
                style={s.botonVidrio}
                tinte={cargando ? pastel.cielo : colors.verdeClaro}
                estilo="clear"
                interactivo
              >
                {cargando ? (
                  <ActivityIndicator color={colors.verdeOscuro} />
                ) : (
                  <>
                    <Text style={s.botonTexto}>Entrar</Text>
                    <View style={s.botonIcono}>
                      <Feather name="arrow-right" size={icono} color={colors.superficie} />
                    </View>
                  </>
                )}
              </Vidrio>
            </Pressable>

            <Pressable
              onPress={() => {
                setModoFacial((activo) => !activo);
                setError('');
                limpiarAviso();
              }}
              accessibilityRole="button"
              accessibilityLabel="Mostrar opción de inicio de sesión con rostro"
              style={({ pressed }) => [s.botonSecundario, pressed && s.botonPresionado]}
            >
              <Vidrio style={s.botonVidrioSecundario} tinte={pastel.cielo} estilo="clear" interactivo>
                <Feather name="camera" size={icono} color={colors.verdeOscuro} />
                <Text style={s.botonTexto}>
                  {modoFacial ? 'Ocultar opción facial' : 'Entrar con rostro'}
                </Text>
              </Vidrio>
            </Pressable>

                        {modoFacial && (
              <View style={s.facial}>
                <Text style={s.facialTitulo}>Validación facial</Text>
                <Text style={s.facialTexto}>
                  La fotografía es obligatoria. El token facial dura 10 minutos; si vence,
                  vuelve a validar tu rostro para abrir el locker.
                </Text>

                <Pressable
                  onPress={() => { setUsarCamaraLocker((v) => !v); setError(''); limpiarAviso(); }}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.botonSecundario, pressed && s.botonPresionado]}
                >
                  <Vidrio style={s.botonVidrioSecundario} tinte={pastel.menta} estilo="clear" interactivo>
                    <Feather name={usarCamaraLocker ? 'smartphone' : 'video'} size={icono} color={colors.verdeOscuro} />
                    <Text style={s.botonTexto}>
                      {usarCamaraLocker ? 'Usar foto del teléfono' : 'Usar cámara del locker (Raspberry)'}
                    </Text>
                  </Vidrio>
                </Pressable>

                {usarCamaraLocker ? (
                  <View style={{ gap: 8 }}>
                    <Text style={s.facialTexto}>
                      Mira a la cámara conectada al locker y presiona el botón. La Pi tomará la foto y el sistema la validará.
                    </Text>
                    <Text style={s.etiquetaCampo}>Código del locker</Text>
                    <Vidrio style={[s.campo]} tinte={colors.superficie} estilo="clear">
                      <Feather name="box" size={icono} color={colors.textoSuave} />
                      <TextInput
                        style={s.input}
                        placeholder="L-01"
                        placeholderTextColor={colors.textoSuave}
                        autoCapitalize="characters"
                        value={codigoLocker}
                        onChangeText={setCodigoLocker}
                      />
                    </Vidrio>
                  </View>
                ) : (
                  <SelectorFoto
                    titulo="Foto del rostro"
                    descripcion="Usa la cámara frontal o una foto reciente en la que se vea tu rostro."
                    obligatoria
                    camaraFrontal
                    foto={foto}
                    onCambiar={setFoto}
                  />
                )}

<Pressable
                  disabled={cargandoFacial}
                  onPress={entrarConRostro}
                  accessibilityRole="button"
                  style={({ pressed }) => [s.boton, pressed && !cargandoFacial && s.botonPresionado]}
                >
                  <Vidrio
                    style={s.botonVidrio}
                    tinte={cargandoFacial ? pastel.cielo : colors.verdeClaro}
                    estilo="clear"
                    interactivo
                  >
                    {cargandoFacial ? (
                      <ActivityIndicator color={colors.verdeOscuro} />
                    ) : (
                      <>
                        <Text style={s.botonTexto}>Validar rostro</Text>
                        <View style={s.botonIcono}>
                          <Feather name="arrow-right" size={icono} color={colors.superficie} />
                        </View>
                      </>
                    )}
                  </Vidrio>
                </Pressable>
              </View>
            )}
          </View>
        </Vidrio>

        <Pressable
          onPress={() => router.push('/recuperar')}
          testID="enlace-recuperar"
          accessibilityRole="link"
          style={({ pressed }) => [s.registro, pressed && s.registroPresionado]}
        >
          <Text style={s.registroTexto}>
            <Text style={s.registroEnlace}>¿Olvidaste tu contraseña?</Text>
          </Text>
        </Pressable>

        <Pressable
          onPress={() => router.push('/registro')}
          style={({ pressed }) => [s.registro, pressed && s.registroPresionado]}
        >
          <Text style={s.registroTexto}>
            ¿No tienes cuenta? <Text style={s.registroEnlace}>Regístrate</Text>
          </Text>
        </Pressable>

        <View style={s.beneficios}>
          <Vidrio style={s.beneficio} tinte={pastel.menta} estilo="clear">
            <Feather name="zap" size={iconoPequeno} color={colors.verdeOscuro} />
            <Text style={s.beneficioTexto}>Rápido</Text>
          </Vidrio>
          <Vidrio style={s.beneficio} tinte={pastel.cielo} estilo="clear">
            <Feather name="shield" size={iconoPequeno} color={colors.verdeOscuro} />
            <Text style={s.beneficioTexto}>Seguro</Text>
          </Vidrio>
          <Vidrio style={s.beneficio} tinte={pastel.lavanda} estilo="clear">
            <Feather name="heart" size={iconoPequeno} color={colors.verdeOscuro} />
            <Text style={s.beneficioTexto}>Simple</Text>
          </Vidrio>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
