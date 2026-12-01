import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Boton } from '@/components/cruce/boton';
import { Chip } from '@/components/cruce/chip';
import { GestionUsuarios, TuCuenta } from '@/components/cruce/cuenta';
import { Icono, type NombreIcono } from '@/components/cruce/icono';
import { Pantalla } from '@/components/cruce/pantalla';
import { RequiereSesion } from '@/components/cruce/requiere-sesion';
import { Segmentado } from '@/components/cruce/segmentado';
import { Semaforo } from '@/components/cruce/semaforo';
import { Tarjeta } from '@/components/cruce/tarjeta';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { useEstadoCruce } from '@/hooks/use-estado-cruce';
import { useSesion } from '@/hooks/use-sesion';
import { apiCruce, mensajeDeError } from '@/services/api-cruce';
import type { ColorLuz, EstadoCruceDto, ModoOperacion } from '@/types/cruce';
import {
  ACCESOS,
  colorDeLuz,
  hayConflicto,
  predecirCicloAutomatico,
  predecirManual,
} from '@/utils/cruce';

const LUCES: { valor: ColorLuz; etiqueta: string }[] = [
  { valor: 'verde', etiqueta: 'Verde' },
  { valor: 'amarillo', etiqueta: 'Ámbar' },
  { valor: 'rojo', etiqueta: 'Rojo' },
];

function modoActual(estado: EstadoCruceDto | null): ModoOperacion | null {
  if (!estado || estado.modo === 'ambulancia') return null;
  if (estado.modo === 'manual') return 'manual';
  return estado.adaptativo ? 'adaptativo' : 'fijo';
}

function coloresDe(estado: EstadoCruceDto | null): (ColorLuz | null)[] {
  return ACCESOS.map((a) => estado?.accesos.find((x) => x.numero === a.numero)?.color ?? null);
}

/** Pestana "Control": modo de operacion, colores manuales por acceso y acciones rapidas. */
/**
 * Pestana "Control". El administrador cambia el modo, aplica colores manuales,
 * detiene el cruce y da de alta usuarios; el operador solo ve su cuenta (la
 * API tambien rechaza sus comandos con 403).
 */
export default function ControlScreen() {
  const { esAdmin } = useSesion();
  return <RequiereSesion titulo="Centro de control">{esAdmin ? <ControlAdministrador /> : <ControlOperador />}</RequiereSesion>;
}

function ControlOperador() {
  const c = useCruceTheme();
  return (
    <Pantalla titulo="Centro de control">
      <Tarjeta etiqueta="Permisos" titulo="Solo el administrador controla el cruce">
        <View style={styles.filaCandado}>
          <Icono nombre="candado" color={c.textoSuave} tamano={22} />
          <Text style={[styles.textoCandado, { color: c.textoSuave }]}>
            Con tu usuario de operador puedes monitorear el cruce, ver las estadísticas y activar corredores de
            emergencia. Para cambiar el modo o los colores, pídeselo a un administrador.
          </Text>
        </View>
      </Tarjeta>
      <TuCuenta />
    </Pantalla>
  );
}

function ControlAdministrador() {
  const c = useCruceTheme();
  const { estado, ejecutarComando } = useEstadoCruce();

  const [borrador, setBorrador] = useState<(ColorLuz | null)[]>(() => coloresDe(estado));
  const [editado, setEditado] = useState(false);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  const modo = modoActual(estado);
  const enManual = estado?.modo === 'manual';
  const enEmergencia = estado?.modo === 'ambulancia';

  // mientras no haya cambios sin aplicar, el borrador sigue al estado real
  useEffect(() => {
    if (!editado) setBorrador(coloresDe(estado));
  }, [estado, editado]);

  /**
   * La pantalla cambia en cuanto se toca el boton (prediccion); el boton sigue
   * "cargando" hasta que el ESP32 confirma por Azure, y si falla todo regresa.
   */
  const ejecutar = async (
    clave: string,
    prediccion: (actual: EstadoCruceDto) => EstadoCruceDto,
    accion: () => Promise<EstadoCruceDto>,
    mensaje?: string
  ) => {
    setOcupado(clave);
    setError(null);
    setExito(null);
    try {
      await ejecutarComando(prediccion, accion, (real) => real);
      setEditado(false);
      if (mensaje) setExito(mensaje);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setOcupado(null);
    }
  };

  const cambiarModo = (nuevo: ModoOperacion) => {
    if (nuevo === modo) return;
    const prediccion = nuevo === 'manual' ? predecirManual() : predecirCicloAutomatico(nuevo === 'adaptativo');
    void ejecutar('modo', prediccion, () => apiCruce.cambiarModo(nuevo));
  };

  const elegirLuz = (indice: number, luz: ColorLuz) => {
    setExito(null);
    setEditado(true);
    setBorrador((prev) => prev.map((v, i) => (i === indice ? luz : v)));
  };

  const preset = (valores: ColorLuz[]) => {
    setExito(null);
    setEditado(true);
    setBorrador(valores);
  };

  const aplicar = () => {
    const accesos = ACCESOS.flatMap((a, i) => {
      const color = borrador[i];
      return color ? [{ acceso: a.numero as number, color }] : [];
    });
    if (accesos.length === 0) {
      setError('Elige al menos un color antes de aplicar.');
      return;
    }
    void ejecutar('aplicar', predecirManual(accesos), () => apiCruce.aplicarSecuencia(accesos), 'Secuencia aplicada al cruce.');
  };

  const detenerTodo = () => {
    const todoRojo = ACCESOS.map((a) => ({ acceso: a.numero as number, color: 'rojo' as const }));
    const accion = () =>
      void ejecutar('detener', predecirManual(todoRojo), () => apiCruce.detenerTodo(), 'Los 4 accesos están en rojo.');
    if (Platform.OS === 'web') {
      accion();
      return;
    }
    Alert.alert('¿Detener todos los semáforos?', 'Los 4 accesos pasan a rojo y el cruce queda en control manual.', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Detener', style: 'destructive', onPress: accion },
    ]);
  };

  const conflicto = hayConflicto(borrador);

  return (
    <Pantalla titulo="Centro de control">
      <Tarjeta etiqueta="Configuración operativa" titulo="Modo del cruce">
        <Segmentado
          etiqueta="Modo de operación"
          opciones={[
            { valor: 'adaptativo', etiqueta: 'Adaptativo' },
            { valor: 'fijo', etiqueta: 'Fijo' },
            { valor: 'manual', etiqueta: 'Manual' },
          ]}
          valor={modo}
          onCambio={cambiarModo}
          deshabilitado={!estado || enEmergencia || ocupado !== null}
        />
        <Text style={[styles.explicacion, { color: c.textoSuave }]}>
          {enEmergencia
            ? 'Hay un corredor de emergencia activo. Finalízalo en la pestaña Emergencias para cambiar de modo.'
            : modo === 'adaptativo'
              ? 'Cada acceso recibe 1.5 s de verde más 0.3 s por vehículo que ve la cámara, hasta 5 s. Sin datos de la cámara usa el tiempo fijo.'
              : modo === 'fijo'
                ? 'Todos los accesos reciben 2.5 s de verde, 1.2 s de aviso parpadeante, 1 s de ámbar y 0.5 s en rojo antes del siguiente turno.'
                : modo === 'manual'
                  ? 'El ciclo automático está detenido. Elige el color de cada acceso abajo y aplica la secuencia.'
                  : 'Conectando con el cruce…'}
        </Text>
        {modo === 'adaptativo' || modo === 'fijo' ? (
          <Text style={[styles.notaTiempos, { color: c.textoTenue }]}>
            Tiempos del banco de pruebas; se ajustan en Embebidos/ESP32/semaforo_v2/semaforo_v2.ino.
          </Text>
        ) : null}
      </Tarjeta>

      {error ? <Mensaje texto={error} tono="peligro" /> : null}
      {exito ? <Mensaje texto={exito} tono="exito" /> : null}

      <Tarjeta
        etiqueta="Control manual"
        titulo="Estado de semáforos"
        accesorio={enManual ? <Chip texto={editado ? 'Sin aplicar' : 'Al día'} tono={editado ? 'aviso' : 'exito'} punto /> : null}
        sinRelleno>
        {!enManual ? (
          <View style={styles.bloqueado}>
            <Text style={[styles.explicacion, { color: c.textoSuave }]}>
              Para cambiar cada acceso a mano, cambia el modo a Manual. Los colores de abajo son los que tiene el cruce
              ahora.
            </Text>
            {!enEmergencia ? (
              <Boton
                titulo="Pasar a control manual"
                icono="control"
                variante="secundario"
                cargando={ocupado === 'modo'}
                deshabilitado={!estado || ocupado !== null}
                onPress={() => cambiarModo('manual')}
              />
            ) : null}
          </View>
        ) : (
          <View style={styles.presets}>
            <Preset texto="Accesos 1–2 en verde" onPress={() => preset(['verde', 'verde', 'rojo', 'rojo'])} />
            <Preset texto="Accesos 3–4 en verde" onPress={() => preset(['rojo', 'rojo', 'verde', 'verde'])} />
          </View>
        )}

        {ACCESOS.map((a, i) => {
          const actual = estado?.accesos.find((x) => x.numero === a.numero)?.color ?? null;
          const elegido = borrador[i] ?? null;
          return (
            <View key={a.numero} style={[styles.fila, { borderTopColor: c.borde }]}>
              <View style={styles.filaInfo}>
                <View style={[styles.letra, { borderColor: c.borde }]}>
                  <Text style={[styles.textoLetra, { color: c.textoSuave }]}>S{a.numero}</Text>
                </View>
                <View style={styles.nombres}>
                  <Text style={[styles.nombre, { color: c.texto }]}>{a.nombre}</Text>
                  <Text style={[styles.calle, { color: c.textoTenue }]}>{a.calle}</Text>
                </View>
                <Semaforo
                  color={enManual ? elegido : actual}
                  tamano={13}
                  horizontal
                  accessibilityLabel={`${a.nombre}: ${enManual ? (elegido ?? 'apagado') : (actual ?? 'apagado')}`}
                />
              </View>
              {enManual ? (
                <View style={styles.luces} accessibilityRole="radiogroup" accessibilityLabel={`Color para ${a.nombre}`}>
                  {LUCES.map((l) => {
                    const sel = elegido === l.valor;
                    const tinte = colorDeLuz(c, l.valor);
                    return (
                      <Pressable
                        key={l.valor}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: sel }}
                        accessibilityLabel={`${a.nombre} en ${l.etiqueta}`}
                        onPress={() => elegirLuz(i, l.valor)}
                        style={({ pressed }) => [
                          styles.luz,
                          {
                            borderColor: sel ? tinte : c.borde,
                            backgroundColor: sel ? c.superficieAlterna : c.superficie,
                            opacity: pressed ? 0.75 : 1,
                          },
                        ]}>
                        <View style={[styles.puntoLuz, { backgroundColor: tinte, opacity: sel ? 1 : 0.45 }]} />
                        <Text style={[styles.textoLuz, { color: sel ? c.texto : c.textoSuave }]}>{l.etiqueta}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </View>
          );
        })}

        {enManual ? (
          <View style={[styles.pie, { borderTopColor: c.borde }]}>
            {conflicto ? (
              <Mensaje
                texto="Conflicto de seguridad: los accesos 1–2 y 3–4 no pueden tener verde o ámbar al mismo tiempo."
                tono="peligro"
              />
            ) : null}
            <Boton
              titulo="Aplicar secuencia"
              icono="listo"
              cargando={ocupado === 'aplicar'}
              deshabilitado={conflicto || !editado || ocupado !== null}
              onPress={aplicar}
            />
          </View>
        ) : null}
      </Tarjeta>

      <Tarjeta etiqueta="Acciones rápidas" sinRelleno>
        <Accion
          icono="emergencia"
          titulo="Activar corredor de emergencia"
          detalle="Prioridad de paso para una unidad"
          onPress={() => router.navigate('/emergencias')}
        />
        <Accion
          icono="detener"
          titulo="Detener todos los semáforos"
          detalle="Los 4 accesos en rojo"
          peligro
          deshabilitado={!estado || ocupado !== null}
          onPress={detenerTodo}
        />
      </Tarjeta>
      <GestionUsuarios />
      <TuCuenta />
    </Pantalla>
  );
}

function Preset({ texto, onPress }: { texto: string; onPress: () => void }) {
  const c = useCruceTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.preset, { borderColor: c.borde, backgroundColor: c.fondo, opacity: pressed ? 0.7 : 1 }]}>
      <View style={[styles.puntoLuz, { backgroundColor: c.luzVerde }]} />
      <Text style={[styles.textoPreset, { color: c.texto }]}>{texto}</Text>
    </Pressable>
  );
}

function Accion({
  icono,
  titulo,
  detalle,
  onPress,
  peligro = false,
  deshabilitado = false,
}: {
  icono: NombreIcono;
  titulo: string;
  detalle: string;
  onPress: () => void;
  peligro?: boolean;
  deshabilitado?: boolean;
}) {
  const c = useCruceTheme();
  const color = peligro ? c.peligroTexto : c.texto;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: deshabilitado }}
      disabled={deshabilitado}
      onPress={onPress}
      style={({ pressed }) => [styles.accion, { borderTopColor: c.borde, opacity: deshabilitado ? 0.5 : pressed ? 0.7 : 1 }]}>
      <View style={[styles.iconoAccion, { backgroundColor: peligro ? c.peligroFondo : c.superficieAlterna }]}>
        <Icono nombre={icono} color={color} tamano={20} />
      </View>
      <View style={styles.textosAccion}>
        <Text style={[styles.tituloAccion, { color }]}>{titulo}</Text>
        <Text style={[styles.detalleAccion, { color: c.textoTenue }]}>{detalle}</Text>
      </View>
      <Icono nombre="flecha" color={c.textoTenue} tamano={18} />
    </Pressable>
  );
}

function Mensaje({ texto, tono }: { texto: string; tono: 'peligro' | 'exito' }) {
  const c = useCruceTheme();
  const fondo = tono === 'peligro' ? c.peligroFondo : c.acentoFondo;
  const color = tono === 'peligro' ? c.peligroTexto : c.acentoTexto;
  return (
    <View accessibilityRole="alert" style={[styles.mensaje, { backgroundColor: fondo }]}>
      <Icono nombre={tono === 'peligro' ? 'alerta' : 'listo'} color={color} tamano={18} />
      <Text style={[styles.textoMensaje, { color }]}>{texto}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  filaCandado: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  textoCandado: {
    flex: 1,
    fontSize: 14,
    lineHeight: 21,
  },
  explicacion: {
    fontSize: 14,
    lineHeight: 20,
  },
  notaTiempos: {
    fontSize: 12,
    lineHeight: 17,
  },
  bloqueado: {
    gap: 12,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 16,
  },
  presets: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 14,
  },
  preset: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: Radio.pildora,
  },
  textoPreset: {
    fontSize: 13,
    fontWeight: '700',
  },
  fila: {
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  filaInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  letra: {
    width: 36,
    height: 30,
    borderRadius: Radio.chico - 2,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoLetra: {
    fontSize: 12,
    fontWeight: '800',
  },
  nombres: {
    flex: 1,
  },
  nombre: {
    fontSize: 16,
    fontWeight: '700',
  },
  calle: {
    fontSize: 12,
  },
  luces: {
    flexDirection: 'row',
    gap: 8,
  },
  luz: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1.5,
    borderRadius: Radio.chico + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  puntoLuz: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  textoLuz: {
    fontSize: 14,
    fontWeight: '700',
  },
  pie: {
    gap: 12,
    padding: 18,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  accion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: 64,
  },
  iconoAccion: {
    width: 40,
    height: 40,
    borderRadius: Radio.chico,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textosAccion: {
    flex: 1,
    gap: 2,
  },
  tituloAccion: {
    fontSize: 15,
    fontWeight: '700',
  },
  detalleAccion: {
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
