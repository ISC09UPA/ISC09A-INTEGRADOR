import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Feather } from '@expo/vector-icons';
import Vidrio from '@/components/ui/Vidrio';
import Boton from '@/components/ui/Boton';
import SelectorFoto from '@/components/auth/SelectorFoto';
import { listarComandosRenta, solicitarApertura, obtenerComando } from '@/api/dispositivosService';
import { mensajeError } from '@/api/errores';
import { useConexion } from '@/api/conexion';
import { suscribir } from '@/api/tiempoReal';
import { confirmar } from '@/utils/confirmar';
import { useAuth } from '@/context/AuthContext';
import { useDiseno } from '@/hooks/useDiseno';
import { useTokenFacial } from '@/hooks/useTokenFacial';
import { colors, font, pastel, radius } from '@/constants/tokens';
import type { ComandoDispositivo, FotoAdjunto, Renta } from '@/types';

type Fase =
  | 'inicial'
  | 'enviando'
  | 'pendiente'
  | 'confirmado'
  | 'rechazado'
  | 'fallido';

type ResultadoConsulta = 'ok' | 'error' | 'ocupado';

// Con WebSocket la confirmación llega al instante; la consulta periódica queda como respaldo.
// Sin WebSocket se consulta cada 2 s para cumplir el objetivo de latencia.
const INTERVALO_CONSULTA_MS = 2000;
const INTERVALO_CONSULTA_WS_MS = 8000;
const MAXIMO_CONSULTAS = 30;

interface Props {
  renta: Renta;
  lockerCodigo?: string;
  onConfirmada?: () => void;
}

export default function AperturaLocker({ renta, lockerCodigo, onConfirmada }: Props) {
  const d = useDiseno();
  const { usuario, iniciarSesionFacial } = useAuth();
  const conexion = useConexion();
  const wsConectado = conexion.ws === 'conectado';
  const {
    estado: tokenEstado,
    verificar: verificarTokenFacial,
    revalidar: revalidarTokenFacial,
  } = useTokenFacial();

  const [foto, setFoto] = useState<FotoAdjunto | null>(null);
  const [validando, setValidando] = useState(false);
  const [errorFacial, setErrorFacial] = useState('');
  const [fase, setFase] = useState<Fase>('inicial');
  const [commandId, setCommandId] = useState<string | null>(null);
  const [mensajeSolicitud, setMensajeSolicitud] = useState('');
  const [comando, setComando] = useState<ComandoDispositivo | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [actualizando, setActualizando] = useState(false);
  const [recuperando, setRecuperando] = useState(false);
  const solicitudRef = useRef(false);
  const consultaRef = useRef(false);
  const recuperacionRef = useRef(false);
  const montadoRef = useRef(false);
  const rentaRecuperacionRef = useRef(renta.id);
  const faseRef = useRef<Fase>('inicial');
  const commandIdRef = useRef<string | null>(null);
  const comandoRef = useRef<ComandoDispositivo | null>(null);

  const esPropietario =
    usuario?.id === renta.usuarioId || usuario?.rol === 'Administrador';
  const rentaActiva = renta.estado === 'Activa';
  const puedeAbrir = rentaActiva && esPropietario;
  const tokenVigente = tokenEstado === 'vigente';
  const necesitaValidacion =
    puedeAbrir && !tokenVigente && tokenEstado !== 'comprobando' && fase !== 'confirmado';
  const puedeSolicitar =
    puedeAbrir &&
    conexion.enLinea &&
    !recuperando &&
    tokenVigente &&
    (fase === 'inicial' || fase === 'rechazado' || fase === 'fallido');
  const enCurso = fase === 'enviando' || fase === 'pendiente';

  useEffect(() => {
    montadoRef.current = true;
    return () => {
      montadoRef.current = false;
    };
  }, []);

  useEffect(() => {
    faseRef.current = fase;
  }, [fase]);

  useEffect(() => {
    commandIdRef.current = commandId;
  }, [commandId]);

  useEffect(() => {
    comandoRef.current = comando;
  }, [comando]);

  useEffect(() => {
    if (rentaRecuperacionRef.current !== renta.id) {
      rentaRecuperacionRef.current = renta.id;
      recuperacionRef.current = false;
    }
  }, [renta.id]);

  // Recupera el comando activo de la renta al montar el detalle. El backend
  // es la fuente de verdad; no se guarda el commandId en el dispositivo.
  useEffect(() => {
    if (!rentaActiva || !esPropietario || recuperacionRef.current) return;

    recuperacionRef.current = true;
    setRecuperando(true);
    const rentaSolicitada = renta.id;

    void (async () => {
      try {
        const comandos = await listarComandosRenta(rentaSolicitada);
        if (
          !montadoRef.current ||
          rentaRecuperacionRef.current !== rentaSolicitada ||
          solicitudRef.current ||
          faseRef.current !== 'inicial' ||
          commandIdRef.current
        ) return;

        const ultimo = comandos[0];
        if (
          !ultimo ||
          (ultimo.estado !== 'Pendiente' && ultimo.estado !== 'Enviado')
        ) return;

        commandIdRef.current = ultimo.commandId;
        faseRef.current = 'pendiente';
        setComando(ultimo);
        setCommandId(ultimo.commandId);
        setMensajeSolicitud(
          'Se retomó el seguimiento de un comando pendiente de confirmación.',
        );
        setError('');
        setAviso('');
        setFase('pendiente');
      } catch (e) {
        if (montadoRef.current && rentaRecuperacionRef.current === rentaSolicitada) {
          setAviso(`No se pudo recuperar el estado del comando. ${mensajeError(e)}`);
        }
      } finally {
        if (rentaRecuperacionRef.current === rentaSolicitada) {
          recuperacionRef.current = false;
          if (montadoRef.current) setRecuperando(false);
        }
      }
    })();
  }, [renta.id, rentaActiva, esPropietario]);

  const aplicarComando = useCallback((actual: ComandoDispositivo): boolean => {
    setComando(actual);

    switch (actual.estado) {
      case 'Ejecutado':
        setFase('confirmado');
        setError('');
        setAviso('');
        onConfirmada?.();
        return true;
      case 'Rechazado':
        setFase('rechazado');
        setError(actual.respuestaDispositivo?.trim() || 'El dispositivo rechazó la apertura.');
        setAviso('');
        return true;
      case 'Expirado':
        setFase('fallido');
        setError('El comando expiró sin recibir confirmación del dispositivo.');
        setAviso('');
        return true;
      case 'ErrorEnvio':
        setFase('fallido');
        setError(
          actual.respuestaDispositivo?.trim() ||
            'El backend no pudo enviar el comando al dispositivo.',
        );
        setAviso('');
        return true;
      default:
        return false;
    }
  }, [onConfirmada]);

  const consultarComando = useCallback(async (): Promise<ResultadoConsulta> => {
    if (!commandId || consultaRef.current) return 'ocupado';

    // La consulta del comando usa el token normal de sesión; no depende del facial.
    consultaRef.current = true;
    try {
      const actual = await obtenerComando(commandId);
      if (!montadoRef.current) return 'ok';
      aplicarComando(actual);
      return 'ok';
    } catch (e) {
      if (montadoRef.current) {
        setAviso(`No fue posible consultar el estado del comando. ${mensajeError(e)}`);
      }
      return 'error';
    } finally {
      consultaRef.current = false;
    }
  }, [commandId, aplicarComando]);

  // Resultado del comando empujado por el backend (WebSocket) en cuanto la Raspberry responde.
  useEffect(() => suscribir('comando', (datos) => {
    if (!montadoRef.current || datos.commandId !== commandIdRef.current) return;
    aplicarComando({ ...(comandoRef.current ?? {}), ...datos } as ComandoDispositivo);
  }), [aplicarComando]);

  useEffect(() => {
    if (!rentaActiva || fase !== 'pendiente' || !commandId) return;
    const intervalo = wsConectado ? INTERVALO_CONSULTA_WS_MS : INTERVALO_CONSULTA_MS;

    let cancelado = false;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    let intentos = 0;

    const consultar = async () => {
      if (cancelado) return;

      const resultado = await consultarComando();
      if (cancelado) return;
      if (resultado === 'ocupado') {
        temporizador = setTimeout(consultar, intervalo);
        return;
      }

      intentos += 1;
      if (intentos >= MAXIMO_CONSULTAS) {
        setAviso(
          'El comando fue enviado, pero el dispositivo todavía no confirma la apertura. Puedes consultar el estado manualmente.',
        );
        return;
      }

      temporizador = setTimeout(consultar, intervalo);
    };

    temporizador = setTimeout(consultar, intervalo);
    return () => {
      cancelado = true;
      if (temporizador) clearTimeout(temporizador);
    };
  }, [rentaActiva, fase, commandId, consultarComando, wsConectado]);

  const validarRostro = async () => {
    setErrorFacial('');
    if (!foto) {
      setErrorFacial('Selecciona o toma una fotografía de tu rostro.');
      return;
    }

    setValidando(true);
    try {
      await iniciarSesionFacial(foto);
      setFoto(null);
      revalidarTokenFacial();
      setAviso('');
    } catch (e) {
      setErrorFacial(mensajeError(e));
    } finally {
      setValidando(false);
    }
  };

  const abrir = async () => {
    if (solicitudRef.current) return;
    solicitudRef.current = true;
    const seguro = await confirmar(
      'Abrir locker',
      `Se enviará la orden de apertura a ${lockerCodigo ?? 'tu locker'}. Asegúrate de estar frente a él.`,
      'Abrir',
    );
    if (!seguro) {
      solicitudRef.current = false;
      return;
    }
    setError('');
    setAviso('');

    try {
      const vigenteAhora = await verificarTokenFacial();
      if (!vigenteAhora) {
        setError('Tu validación facial venció. Vuelve a validar el rostro para continuar.');
        return;
      }

      faseRef.current = 'enviando';
      commandIdRef.current = null;
      setFase('enviando');
      setCommandId(null);
      setComando(null);
      setMensajeSolicitud('');

      const solicitud = await solicitarApertura(renta.id);
      if (!solicitud.commandId) {
        throw new Error('El servidor no devolvió el identificador del comando.');
      }

      commandIdRef.current = solicitud.commandId;
      faseRef.current = 'pendiente';
      setCommandId(solicitud.commandId);
      setMensajeSolicitud(solicitud.message);
      setFase('pendiente');
    } catch (e) {
      faseRef.current = 'inicial';
      setError(mensajeError(e));
      setFase('inicial');
      revalidarTokenFacial();
    } finally {
      solicitudRef.current = false;
    }
  };

  const actualizarEstado = async () => {
    if (actualizando) return;
    setActualizando(true);
    try {
      const resultado = await consultarComando();
      if (resultado === 'ok' && montadoRef.current) setAviso('');
    } finally {
      if (montadoRef.current) setActualizando(false);
    }
  };

  return (
    <Vidrio
      tinte={pastel.cielo}
      style={[s.tarjeta, { padding: d.estrecho ? 14 : 18, gap: d.bajo ? 10 : 12 }]}
    >
      <View style={s.cabecera}>
        <View style={s.tituloGrupo}>
          <Feather name="unlock" size={d.icono} color={colors.verdeOscuro} />
          <Text style={[s.titulo, { fontSize: d.estrecho ? 15 : 16 }]}>
            Apertura del locker
          </Text>
        </View>
        {!!lockerCodigo && (
          <Text style={[s.locker, { fontSize: d.estrecho ? 11 : 12 }]}>{lockerCodigo}</Text>
        )}
      </View>

      {!esPropietario ? (
        <Vidrio tinte={pastel.rosa} estilo="clear" style={s.mensajeCaja}>
          <Feather name="alert-circle" size={d.icono} color={colors.alerta} />
          <Text style={[s.mensajeTexto, { color: colors.alerta, fontSize: d.texto }]}>
            La renta no pertenece al usuario autenticado.
          </Text>
        </Vidrio>
      ) : !rentaActiva ? (
        <Vidrio tinte={pastel.durazno} estilo="clear" style={s.mensajeCaja}>
          <Feather name="alert-circle" size={d.icono} color={colors.ocupado} />
          <Text style={[s.mensajeTexto, { color: colors.textoSuave, fontSize: d.texto }]}>
            {renta.estado === 'Excedida'
              ? 'Esta renta está excedida. La apertura del locker está bloqueada hasta que un administrador resuelva la situación.'
              : 'La renta está finalizada; no se permite solicitar la apertura.'}
          </Text>
        </Vidrio>
      ) : (
        <>
          {recuperando && fase === 'inicial' && (
            <Vidrio tinte={colors.superficie} estilo="clear" style={s.estadoCaja}>
              <ActivityIndicator color={colors.verdeOscuro} />
              <Text style={[s.estadoTexto, { fontSize: d.texto }]}>
                Recuperando el estado del comando...
              </Text>
            </Vidrio>
          )}

          {fase === 'enviando' && (
            <Vidrio tinte={colors.superficie} estilo="clear" style={s.estadoCaja}>
              <ActivityIndicator color={colors.verdeOscuro} />
              <Text style={[s.estadoTexto, { fontSize: d.texto }]}>
                Enviando la solicitud al backend...
              </Text>
            </Vidrio>
          )}

          {fase === 'pendiente' && (
            <Vidrio tinte={pastel.lavanda} estilo="clear" style={s.estadoCaja}>
              <Feather name="clock" size={d.icono} color={colors.verdeOscuro} />
              <View style={s.estadoContenido}>
                <Text style={[s.estadoTitulo, { fontSize: d.texto }]}>
                  Comando enviado; apertura pendiente de confirmación
                </Text>
                <Text style={[s.estadoTexto, { fontSize: d.estrecho ? 11 : 12 }]}>
                  El locker todavía no se ha abierto. La confirmación solo aparece cuando el
                  backend recibe el evento de ejecución del dispositivo.
                </Text>
                {!!mensajeSolicitud && (
                  <Text style={[s.estadoDetalle, { fontSize: d.estrecho ? 10 : 11 }]}>
                    {mensajeSolicitud}
                  </Text>
                )}
                {!!comando && (
                  <Text style={[s.estadoDetalle, { fontSize: d.estrecho ? 10 : 11 }]}>
                    Estado del comando: {comando.estado}
                  </Text>
                )}
              </View>
            </Vidrio>
          )}

          {fase === 'confirmado' && (
            <Vidrio tinte={pastel.menta} estilo="clear" style={s.estadoCaja}>
              <Feather name="check-circle" size={d.icono} color={colors.verdeOscuro} />
              <View style={s.estadoContenido}>
                <Text style={[s.estadoTitulo, { color: colors.verdeOscuro, fontSize: d.texto }]}>
                  Apertura confirmada por el dispositivo
                </Text>
                <Text style={[s.estadoTexto, { fontSize: d.estrecho ? 11 : 12 }]}>
                  El backend registró el comando como ejecutado tras recibir la confirmación del
                  dispositivo.
                </Text>
                {!!comando?.respuestaDispositivo && (
                  <Text style={[s.estadoDetalle, { fontSize: d.estrecho ? 10 : 11 }]}>
                    {comando.respuestaDispositivo}
                  </Text>
                )}
              </View>
            </Vidrio>
          )}

          {!!error && fase !== 'pendiente' && fase !== 'confirmado' && (
            <Vidrio tinte={pastel.rosa} estilo="clear" style={s.mensajeCaja}>
              <Feather name="alert-circle" size={d.icono} color={colors.alerta} />
              <Text style={[s.mensajeTexto, { color: colors.alerta, fontSize: d.texto }]}>
                {error}
              </Text>
            </Vidrio>
          )}

          {!!aviso && (
            <Vidrio tinte={pastel.durazno} estilo="clear" style={s.mensajeCaja}>
              <Feather name="info" size={d.icono} color={colors.verdeOscuro} />
              <Text style={[s.mensajeTexto, { color: colors.textoSuave, fontSize: d.texto }]}>
                {aviso}
              </Text>
            </Vidrio>
          )}

          {necesitaValidacion && (
            <Vidrio
              tinte={pastel.durazno}
              estilo="clear"
              style={[s.facial, { padding: d.estrecho ? 10 : 12 }]}
            >
              <Text style={[s.facialTitulo, { fontSize: d.estrecho ? 13 : 14 }]}>
                {tokenEstado === 'vencido'
                  ? 'Tu validación facial venció'
                  : 'Necesitas validar tu rostro'}
              </Text>
              <Text style={[s.facialTexto, { fontSize: d.estrecho ? 11 : 12 }]}>
                El backend exige un token facial vigente para abrir el locker. La validación
                facial dura 10 minutos.
              </Text>
              <SelectorFoto
                titulo="Foto del rostro"
                descripcion="Usa la cámara frontal o una foto reciente donde se vea tu rostro."
                obligatoria
                camaraFrontal
                foto={foto}
                onCambiar={setFoto}
              />
              <Boton
                titulo="Validar rostro"
                icono="camera"
                onPress={validarRostro}
                cargando={validando}
                disabled={!foto || validando}
              />
              {!!errorFacial && (
                <Text style={[s.errorFacial, { fontSize: d.estrecho ? 11 : 12 }]}>
                  {errorFacial}
                </Text>
              )}
            </Vidrio>
          )}

          {fase === 'pendiente' && (
            <Boton
              titulo="Consultar estado"
              variante="claro"
              icono="refresh-cw"
              onPress={actualizarEstado}
              cargando={actualizando}
              disabled={actualizando}
            />
          )}

          {puedeAbrir && !conexion.enLinea && fase !== 'confirmado' && (
            <Vidrio tinte={pastel.rosa} estilo="clear" style={s.mensajeCaja}>
              <Feather name="wifi-off" size={d.icono} color={colors.alerta} />
              <Text style={[s.mensajeTexto, { color: colors.alerta, fontSize: d.texto }]}>
                Necesitas conexión para abrir el locker. Por seguridad la apertura no se guarda
                para después.
              </Text>
            </Vidrio>
          )}

          {puedeSolicitar && (
            <Boton
              titulo="Solicitar apertura"
              icono="unlock"
              onPress={abrir}
            />
          )}

          {!enCurso && fase !== 'confirmado' && (
            <Text style={[s.nota, { fontSize: d.estrecho ? 10 : 11 }]}>
              La solicitud no finaliza la renta ni confirma la apertura física por sí sola.
            </Text>
          )}
        </>
      )}
    </Vidrio>
  );
}

const s = StyleSheet.create({
  tarjeta: { borderRadius: radius.lg },
  cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  tituloGrupo: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  titulo: { fontFamily: font.bold, color: colors.texto },
  locker: { fontFamily: font.medium, color: colors.textoSuave },
  mensajeCaja: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12 },
  mensajeTexto: { flex: 1, fontFamily: font.regular, lineHeight: 18 },
  estadoCaja: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12 },
  estadoContenido: { flex: 1, gap: 4 },
  estadoTitulo: { fontFamily: font.bold, color: colors.texto },
  estadoTexto: { fontFamily: font.regular, color: colors.textoSuave, lineHeight: 18 },
  estadoDetalle: { fontFamily: font.regular, color: colors.textoSuave, fontStyle: 'italic' },
  facial: { gap: 10, borderRadius: radius.md },
  facialTitulo: { fontFamily: font.bold, color: colors.texto },
  facialTexto: { fontFamily: font.regular, color: colors.textoSuave, lineHeight: 18 },
  errorFacial: { fontFamily: font.regular, color: colors.alerta },
  nota: { fontFamily: font.regular, color: colors.textoSuave, textAlign: 'center' },
});
