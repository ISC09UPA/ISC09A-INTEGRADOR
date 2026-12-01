import { useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Boton } from '@/components/cruce/boton';
import { Chip } from '@/components/cruce/chip';
import { Icono, type NombreIcono } from '@/components/cruce/icono';
import { Pantalla } from '@/components/cruce/pantalla';
import { RequiereSesion } from '@/components/cruce/requiere-sesion';
import { Segmentado } from '@/components/cruce/segmentado';
import { Tarjeta } from '@/components/cruce/tarjeta';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { useAhora, useEstadoCruce } from '@/hooks/use-estado-cruce';
import { apiCruce, mensajeDeError } from '@/services/api-cruce';
import type { EmergenciaDto, TipoEmergencia } from '@/types/cruce';
import {
  ACCESOS,
  formatoTiempo,
  horaCorta,
  nombreAcceso,
  predecirEmergencia,
  predecirFinEmergencia,
  TIPOS_EMERGENCIA,
  textoTipoEmergencia,
} from '@/utils/cruce';

const ICONO_TIPO: Record<TipoEmergencia, NombreIcono> = {
  medica: 'medica',
  incendio: 'incendio',
  seguridad: 'seguridad',
};

/** Pestana "Emergencias": pedir el corredor de paso en dos pasos y ver el historial. */
export default function EmergenciasScreen() {
  return (
    <RequiereSesion titulo="Prioridad de emergencia">
      <EmergenciasContenido />
    </RequiereSesion>
  );
}

function EmergenciasContenido() {
  const c = useCruceTheme();
  const { estado, ejecutarComando } = useEstadoCruce();

  const [unidad, setUnidad] = useState('');
  const [acceso, setAcceso] = useState<number>(1);
  const [tipo, setTipo] = useState<TipoEmergencia>('medica');
  const [eta, setEta] = useState(2);
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [recientes, setRecientes] = useState<EmergenciaDto[]>([]);

  const cargarRecientes = useCallback(async () => {
    try {
      setRecientes(await apiCruce.emergenciasRecientes(5));
    } catch {
      // si la base de datos no responde, el historial simplemente no se muestra
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void cargarRecientes();
    }, [cargarRecientes])
  );

  const corredorActivo = estado?.modo === 'ambulancia';

  const revisar = () => {
    setError(null);
    setAviso(null);
    if (unidad.trim().length === 0) {
      setError('Escribe la unidad que solicita el paso (ej. AMB-042 Cruz Roja).');
      return;
    }
    setConfirmando(true);
  };

  const confirmar = async () => {
    setEnviando(true);
    setError(null);
    try {
      // el corredor se ve activo al instante; si el backend falla, regresa
      const creada = await ejecutarComando(predecirEmergencia(acceso), () =>
        apiCruce.solicitarEmergencia({ unidad: unidad.trim(), acceso, tipo, etaMinutos: eta })
      );
      setConfirmando(false);
      setUnidad('');
      if (!creada.registrada) {
        setAviso('El corredor está activo, pero no se pudo guardar en el historial (revisa la base de datos).');
      }
      await cargarRecientes();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  const finalizar = async () => {
    setEnviando(true);
    setError(null);
    try {
      await ejecutarComando(predecirFinEmergencia(), () => apiCruce.finalizarEmergencia());
      await cargarRecientes();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Pantalla titulo="Prioridad de emergencia">
      {corredorActivo && estado ? (
        <CorredorActivo
          acceso={estado.accesoAmbulancia ?? 0}
          msTranscurridos={estado.msTranscurridos}
          emergencia={recientes.find((r) => r.activa) ?? null}
          enviando={enviando}
          onFinalizar={finalizar}
        />
      ) : (
        <View style={[styles.bandaProtocolo, { backgroundColor: c.marca }]}>
          <View style={[styles.iconoProtocolo, { backgroundColor: c.peligroSolido }]}>
            <Icono nombre="emergencia" color="#FFFFFF" tamano={22} />
          </View>
          <View style={styles.textosProtocolo}>
            <Text style={[styles.etiquetaProtocolo, { color: c.marcaTextoSuave }]}>PROTOCOLO PRIORITARIO</Text>
            <Text style={[styles.tituloProtocolo, { color: c.marcaTexto }]}>Corredor seguro para la unidad</Text>
            <Text style={[styles.detalleProtocolo, { color: c.marcaTextoSuave }]}>
              El acceso de llegada pasa a verde y los otros tres se detienen hasta que finalices.
            </Text>
          </View>
        </View>
      )}

      {error ? <Mensaje texto={error} tono="peligro" /> : null}
      {aviso ? <Mensaje texto={aviso} tono="aviso" /> : null}

      {!corredorActivo && !confirmando ? (
        <Tarjeta etiqueta="Paso 1 de 2" titulo="Datos de la unidad">
          <Campo etiqueta="Unidad">
            <TextInput
              value={unidad}
              onChangeText={setUnidad}
              placeholder="AMB-042 · Cruz Roja"
              placeholderTextColor={c.textoTenue}
              autoCapitalize="characters"
              maxLength={80}
              returnKeyType="done"
              accessibilityLabel="Unidad que solicita el paso"
              style={[styles.input, { color: c.texto, backgroundColor: c.fondo, borderColor: c.borde }]}
            />
          </Campo>

          <Campo etiqueta="Dirección de llegada">
            <Segmentado
              etiqueta="Dirección de llegada"
              opciones={ACCESOS.map((a) => ({ valor: a.numero as number, etiqueta: a.nombre }))}
              valor={acceso}
              onCambio={setAcceso}
            />
          </Campo>

          <Campo etiqueta="Tipo de emergencia">
            <View style={styles.tipos}>
              {TIPOS_EMERGENCIA.map((t) => {
                const elegido = t.valor === tipo;
                return (
                  <Pressable
                    key={t.valor}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: elegido }}
                    accessibilityLabel={t.etiqueta}
                    onPress={() => setTipo(t.valor)}
                    style={[
                      styles.tipo,
                      {
                        borderColor: elegido ? c.peligro : c.borde,
                        backgroundColor: elegido ? c.peligroFondo : c.superficie,
                      },
                    ]}>
                    <Icono nombre={ICONO_TIPO[t.valor]} color={elegido ? c.peligroTexto : c.textoSuave} tamano={20} />
                    <Text style={[styles.textoTipo, { color: elegido ? c.peligroTexto : c.textoSuave }]}>
                      {t.etiqueta}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </Campo>

          <Campo etiqueta="Tiempo estimado de llegada">
            <View style={[styles.stepper, { borderColor: c.borde, backgroundColor: c.fondo }]}>
              <BotonPaso icono="menos" etiqueta="Un minuto menos" onPress={() => setEta((v) => Math.max(0, v - 1))} />
              <Text style={[styles.eta, { color: c.texto }]} accessibilityLabel={`${eta} minutos`}>
                {eta} min
              </Text>
              <BotonPaso icono="mas" etiqueta="Un minuto más" onPress={() => setEta((v) => Math.min(120, v + 1))} />
            </View>
          </Campo>

          <Boton titulo="Revisar solicitud" icono="flecha" onPress={revisar} variante="primario" />
        </Tarjeta>
      ) : null}

      {!corredorActivo && confirmando ? (
        <Tarjeta etiqueta="Paso 2 de 2" titulo="Confirma el corredor">
          <View style={[styles.resumen, { backgroundColor: c.fondo, borderColor: c.borde }]}>
            <FilaResumen etiqueta="Unidad" valor={unidad.trim()} />
            <FilaResumen etiqueta="Llega por" valor={nombreAcceso(acceso)} />
            <FilaResumen etiqueta="Tipo" valor={textoTipoEmergencia(tipo)} />
            <FilaResumen etiqueta="Llegada estimada" valor={`${eta} min`} />
          </View>
          <View style={[styles.impacto, { backgroundColor: c.peligroFondo }]}>
            <Icono nombre="alerta" color={c.peligroTexto} tamano={18} />
            <Text style={[styles.textoImpacto, { color: c.texto }]}>
              Al confirmar, <Text style={{ fontWeight: '800' }}>{nombreAcceso(acceso)}</Text> cambia a verde de
              inmediato y {ACCESOS.filter((a) => a.numero !== acceso).map((a) => a.nombre).join(', ')} se detienen en
              rojo.
            </Text>
          </View>
          <Boton
            titulo="Solicitar prioridad de paso"
            icono="emergencia"
            variante="peligro"
            cargando={enviando}
            onPress={confirmar}
          />
          <Boton titulo="Volver y editar" variante="secundario" deshabilitado={enviando} onPress={() => setConfirmando(false)} />
        </Tarjeta>
      ) : null}

      <Tarjeta etiqueta="Bitácora" titulo="Emergencias recientes" sinRelleno>
        {recientes.length === 0 ? (
          <Text style={[styles.vacio, { color: c.textoSuave }]}>
            Aún no hay emergencias registradas. Cada solicitud queda guardada con hora, unidad y acceso.
          </Text>
        ) : (
          recientes.map((r, i) => (
            <View
              key={r.id}
              style={[styles.reciente, { borderTopColor: c.borde, borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth }]}>
              <View style={[styles.iconoReciente, { backgroundColor: c.superficieAlterna }]}>
                <Icono nombre={ICONO_TIPO[r.tipo]} color={c.textoSuave} tamano={18} />
              </View>
              <View style={styles.recienteTextos}>
                <Text style={[styles.recienteUnidad, { color: c.texto }]} numberOfLines={1}>
                  {r.unidad}
                </Text>
                <Text style={[styles.recienteDetalle, { color: c.textoTenue }]}>
                  {horaCorta(r.solicitadaEn)} · {r.nombreAcceso} · {textoTipoEmergencia(r.tipo)}
                </Text>
              </View>
              <Chip texto={r.activa ? 'Activa' : 'Finalizada'} tono={r.activa ? 'peligro' : 'neutro'} punto={r.activa} />
            </View>
          ))
        )}
      </Tarjeta>
    </Pantalla>
  );
}

function CorredorActivo({
  acceso,
  msTranscurridos,
  emergencia,
  enviando,
  onFinalizar,
}: {
  acceso: number;
  msTranscurridos: number;
  emergencia: EmergenciaDto | null;
  enviando: boolean;
  onFinalizar: () => void;
}) {
  const c = useCruceTheme();
  const { recibidoEn } = useEstadoCruce();
  const ahora = useAhora(1000);
  const transcurrido = msTranscurridos + Math.max(0, ahora - recibidoEn);

  return (
    <View accessibilityRole="alert" style={[styles.activo, { backgroundColor: c.peligroSolido }]}>
      <View style={styles.activoFila}>
        <View style={styles.activoPunto} />
        <Text style={styles.activoEtiqueta}>CORREDOR ACTIVO</Text>
        <Text style={styles.activoTiempo}>{formatoTiempo(transcurrido)}</Text>
      </View>
      <Text style={styles.activoTitulo}>{nombreAcceso(acceso)} en verde</Text>
      <Text style={styles.activoDetalle}>
        {emergencia
          ? `${emergencia.unidad} · ${textoTipoEmergencia(emergencia.tipo)} · llegada estimada ${emergencia.etaMinutos} min`
          : 'Los demás accesos permanecen en rojo hasta finalizar.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: enviando }}
        disabled={enviando}
        onPress={onFinalizar}
        style={({ pressed }) => [styles.botonFinalizar, { opacity: enviando ? 0.6 : pressed ? 0.85 : 1 }]}>
        <Icono nombre="listo" color={c.peligroSolido} tamano={18} />
        <Text style={[styles.textoFinalizar, { color: c.peligroSolido }]}>
          {enviando ? 'Finalizando…' : 'La unidad ya pasó · Finalizar'}
        </Text>
      </Pressable>
    </View>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  const c = useCruceTheme();
  return (
    <View style={styles.campo}>
      <Text style={[styles.etiquetaCampo, { color: c.textoTenue }]}>{etiqueta.toUpperCase()}</Text>
      {children}
    </View>
  );
}

function BotonPaso({ icono, etiqueta, onPress }: { icono: NombreIcono; etiqueta: string; onPress: () => void }) {
  const c = useCruceTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={etiqueta}
      onPress={onPress}
      style={({ pressed }) => [styles.botonPaso, { backgroundColor: c.superficie, opacity: pressed ? 0.7 : 1 }]}>
      <Icono nombre={icono} color={c.texto} tamano={18} />
    </Pressable>
  );
}

function FilaResumen({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  const c = useCruceTheme();
  return (
    <View style={styles.filaResumen}>
      <Text style={[styles.etiquetaResumen, { color: c.textoTenue }]}>{etiqueta}</Text>
      <Text style={[styles.valorResumen, { color: c.texto }]} numberOfLines={1}>
        {valor}
      </Text>
    </View>
  );
}

function Mensaje({ texto, tono }: { texto: string; tono: 'peligro' | 'aviso' }) {
  const c = useCruceTheme();
  const fondo = tono === 'peligro' ? c.peligroFondo : c.avisoFondo;
  const color = tono === 'peligro' ? c.peligroTexto : c.avisoTexto;
  return (
    <View accessibilityRole="alert" style={[styles.mensaje, { backgroundColor: fondo }]}>
      <Icono nombre="alerta" color={color} tamano={18} />
      <Text style={[styles.textoMensaje, { color }]}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bandaProtocolo: {
    flexDirection: 'row',
    gap: 14,
    padding: 18,
    borderRadius: Radio.grande,
  },
  iconoProtocolo: {
    width: 46,
    height: 46,
    borderRadius: Radio.medio,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textosProtocolo: {
    flex: 1,
    gap: 4,
  },
  etiquetaProtocolo: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  tituloProtocolo: {
    fontSize: 17,
    fontWeight: '800',
  },
  detalleProtocolo: {
    fontSize: 13,
    lineHeight: 18,
  },
  campo: {
    gap: 8,
  },
  etiquetaCampo: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  input: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: Radio.medio,
    paddingHorizontal: 14,
    fontSize: 16,
    fontWeight: '600',
  },
  tipos: {
    flexDirection: 'row',
    gap: 8,
  },
  tipo: {
    flex: 1,
    minHeight: 64,
    borderWidth: 1.5,
    borderRadius: Radio.medio,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  textoTipo: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: Radio.medio,
    padding: 4,
  },
  botonPaso: {
    width: 48,
    height: 44,
    borderRadius: Radio.chico + 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  eta: {
    fontSize: 18,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  resumen: {
    borderWidth: 1,
    borderRadius: Radio.medio,
    padding: 14,
    gap: 10,
  },
  filaResumen: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  etiquetaResumen: {
    fontSize: 14,
  },
  valorResumen: {
    fontSize: 14,
    fontWeight: '700',
    flexShrink: 1,
  },
  impacto: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    borderRadius: Radio.medio,
  },
  textoImpacto: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  activo: {
    borderRadius: Radio.grande,
    padding: 20,
    gap: 8,
  },
  activoFila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  activoPunto: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#FFFFFF',
  },
  activoEtiqueta: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  activoTiempo: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  activoTitulo: {
    color: '#FFFFFF',
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  activoDetalle: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 20,
    opacity: 0.92,
  },
  botonFinalizar: {
    marginTop: 8,
    minHeight: 52,
    borderRadius: Radio.medio,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  textoFinalizar: {
    fontSize: 16,
    fontWeight: '800',
  },
  vacio: {
    fontSize: 13,
    lineHeight: 19,
    padding: 18,
  },
  reciente: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  iconoReciente: {
    width: 36,
    height: 36,
    borderRadius: Radio.chico,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recienteTextos: {
    flex: 1,
    gap: 2,
  },
  recienteUnidad: {
    fontSize: 15,
    fontWeight: '700',
  },
  recienteDetalle: {
    fontSize: 12,
  },
  mensaje: {
    flexDirection: 'row',
    gap: 10,
    padding: 14,
    borderRadius: Radio.medio,
  },
  textoMensaje: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
});
