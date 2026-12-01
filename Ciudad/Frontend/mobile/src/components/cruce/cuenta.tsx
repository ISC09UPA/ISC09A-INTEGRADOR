import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Boton } from '@/components/cruce/boton';
import { Chip } from '@/components/cruce/chip';
import { Icono } from '@/components/cruce/icono';
import { Segmentado } from '@/components/cruce/segmentado';
import { Tarjeta } from '@/components/cruce/tarjeta';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { textoRol, useSesion } from '@/hooks/use-sesion';
import { apiCruce, mensajeDeError } from '@/services/api-cruce';
import type { RolUsuario, UsuarioDto } from '@/types/cruce';

/** Pregunta antes de algo que no se puede deshacer (en web no hay Alert con botones). */
function confirmar(titulo: string, mensaje: string, textoAccion: string, accion: () => void) {
  if (Platform.OS === 'web') {
    accion();
    return;
  }
  Alert.alert(titulo, mensaje, [
    { text: 'Cancelar', style: 'cancel' },
    { text: textoAccion, style: 'destructive', onPress: accion },
  ]);
}

function Campo(props: {
  etiqueta: string;
  valor: string;
  onCambio: (texto: string) => void;
  secreto?: boolean;
  placeholder?: string;
}) {
  const c = useCruceTheme();
  return (
    <View style={styles.campoGrupo}>
      <Text style={[styles.campoEtiqueta, { color: c.textoSuave }]}>{props.etiqueta}</Text>
      <TextInput
        value={props.valor}
        onChangeText={props.onCambio}
        secureTextEntry={props.secreto}
        placeholder={props.placeholder}
        placeholderTextColor={c.textoTenue}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={props.etiqueta}
        style={[styles.campo, { backgroundColor: c.superficieAlterna, borderColor: c.borde, color: c.texto }]}
      />
    </View>
  );
}

function Mensaje({ texto, tono }: { texto: string; tono: 'exito' | 'peligro' }) {
  const c = useCruceTheme();
  return (
    <View
      accessibilityRole={tono === 'peligro' ? 'alert' : undefined}
      style={[styles.mensaje, { backgroundColor: tono === 'peligro' ? c.peligroFondo : c.acentoFondo }]}>
      <Text style={[styles.mensajeTexto, { color: tono === 'peligro' ? c.peligroTexto : c.acentoTexto }]}>{texto}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------

/** Quien soy, cambiar mi contrasena y cerrar sesion (para los dos roles). */
export function TuCuenta() {
  const c = useCruceTheme();
  const { usuario, cerrarSesion } = useSesion();
  const [cambiando, setCambiando] = useState(false);
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [mensaje, setMensaje] = useState<{ texto: string; tono: 'exito' | 'peligro' } | null>(null);

  if (!usuario) return null;

  const guardar = async () => {
    setEnviando(true);
    setMensaje(null);
    try {
      await apiCruce.cambiarContrasena(actual, nueva);
      setActual('');
      setNueva('');
      setCambiando(false);
      setMensaje({ texto: 'Contraseña actualizada.', tono: 'exito' });
    } catch (e) {
      setMensaje({ texto: mensajeDeError(e), tono: 'peligro' });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Tarjeta
      etiqueta="Tu cuenta"
      titulo={usuario.nombreCompleto}
      accesorio={<Chip texto={textoRol(usuario.rol)} tono={usuario.rol === 'administrador' ? 'exito' : 'neutro'} punto />}>
      <View style={styles.fila}>
        <Icono nombre="usuario" color={c.textoSuave} tamano={18} />
        <Text style={[styles.suave, { color: c.textoSuave }]}>Usuario: {usuario.usuario}</Text>
      </View>

      {mensaje ? <Mensaje texto={mensaje.texto} tono={mensaje.tono} /> : null}

      {cambiando ? (
        <View style={styles.formulario}>
          <Campo etiqueta="Contraseña actual" valor={actual} onCambio={setActual} secreto />
          <Campo etiqueta="Contraseña nueva (8+ caracteres)" valor={nueva} onCambio={setNueva} secreto />
          <Boton
            titulo="Guardar contraseña"
            icono="listo"
            onPress={guardar}
            cargando={enviando}
            deshabilitado={!actual || nueva.length < 8}
          />
          <Boton titulo="Cancelar" variante="secundario" onPress={() => setCambiando(false)} deshabilitado={enviando} />
        </View>
      ) : (
        <Boton titulo="Cambiar contraseña" icono="candado" variante="secundario" onPress={() => setCambiando(true)} />
      )}

      <Boton
        titulo="Cerrar sesión"
        icono="salir"
        variante="secundario"
        onPress={() => confirmar('¿Cerrar sesión?', 'Tendrás que volver a escribir tu contraseña.', 'Cerrar sesión', cerrarSesion)}
      />
    </Tarjeta>
  );
}

// ---------------------------------------------------------------------------

const ROLES: { valor: RolUsuario; etiqueta: string }[] = [
  { valor: 'operador', etiqueta: 'Operador' },
  { valor: 'administrador', etiqueta: 'Administrador' },
];

/** Alta y baja de usuarios (la pantalla solo la muestra al administrador; la API tambien lo exige). */
export function GestionUsuarios() {
  const c = useCruceTheme();
  const { usuario: yo } = useSesion();
  const [usuarios, setUsuarios] = useState<UsuarioDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [borrando, setBorrando] = useState<number | null>(null);
  const [nombreUsuario, setNombreUsuario] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [rol, setRol] = useState<RolUsuario>('operador');

  const cargar = useCallback(async () => {
    try {
      setUsuarios(await apiCruce.usuarios());
      setError(null);
    } catch (e) {
      setError(mensajeDeError(e));
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const crear = async () => {
    setEnviando(true);
    setError(null);
    setExito(null);
    try {
      const nuevo = await apiCruce.crearUsuario({ usuario: nombreUsuario.trim(), nombreCompleto: nombreCompleto.trim(), contrasena, rol });
      setNombreUsuario('');
      setNombreCompleto('');
      setContrasena('');
      setRol('operador');
      setCreando(false);
      setExito(`Usuario "${nuevo.usuario}" creado como ${textoRol(nuevo.rol).toLowerCase()}.`);
      await cargar();
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnviando(false);
    }
  };

  const borrar = (u: UsuarioDto) =>
    confirmar(`¿Borrar a ${u.usuario}?`, 'Ya no podrá entrar a la app.', 'Borrar', async () => {
      setBorrando(u.id);
      setError(null);
      setExito(null);
      try {
        await apiCruce.eliminarUsuario(u.id);
        setExito(`Usuario "${u.usuario}" borrado.`);
        await cargar();
      } catch (e) {
        setError(mensajeDeError(e));
      } finally {
        setBorrando(null);
      }
    });

  return (
    <Tarjeta etiqueta="Solo administrador" titulo="Usuarios" accesorio={<Icono nombre="usuarios" color={c.textoSuave} />}>
      {error ? <Mensaje texto={error} tono="peligro" /> : null}
      {exito ? <Mensaje texto={exito} tono="exito" /> : null}

      {usuarios === null ? (
        error ? null : <ActivityIndicator color={c.acento} />
      ) : (
        <View style={[styles.lista, { borderColor: c.borde }]}>
          {usuarios.map((u, i) => (
            <View key={u.id} style={[styles.filaUsuario, i > 0 && { borderTopColor: c.borde, borderTopWidth: StyleSheet.hairlineWidth }]}>
              <View style={styles.flex}>
                <Text style={[styles.nombre, { color: c.texto }]}>
                  {u.nombreCompleto}
                  {u.id === yo?.id ? ' (tú)' : ''}
                </Text>
                <Text style={[styles.detalle, { color: c.textoTenue }]}>
                  {u.usuario} · {textoRol(u.rol)}
                </Text>
              </View>
              {u.id === yo?.id ? null : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Borrar a ${u.usuario}`}
                  disabled={borrando !== null}
                  onPress={() => borrar(u)}
                  style={({ pressed }) => [styles.botonBorrar, { backgroundColor: c.peligroFondo, opacity: pressed || borrando === u.id ? 0.6 : 1 }]}>
                  {borrando === u.id ? (
                    <ActivityIndicator color={c.peligroTexto} />
                  ) : (
                    <Icono nombre="borrar" color={c.peligroTexto} tamano={16} />
                  )}
                </Pressable>
              )}
            </View>
          ))}
        </View>
      )}

      {creando ? (
        <View style={styles.formulario}>
          <Campo etiqueta="Usuario (para iniciar sesión)" valor={nombreUsuario} onCambio={setNombreUsuario} placeholder="maria.lopez" />
          <Campo etiqueta="Nombre completo" valor={nombreCompleto} onCambio={setNombreCompleto} placeholder="María López" />
          <Campo etiqueta="Contraseña (8+ caracteres)" valor={contrasena} onCambio={setContrasena} secreto />
          <Segmentado etiqueta="Rol" opciones={ROLES} valor={rol} onCambio={setRol} />
          <Boton
            titulo="Crear usuario"
            icono="mas"
            onPress={crear}
            cargando={enviando}
            deshabilitado={nombreUsuario.trim().length < 3 || contrasena.length < 8}
          />
          <Boton titulo="Cancelar" variante="secundario" onPress={() => setCreando(false)} deshabilitado={enviando} />
        </View>
      ) : (
        <Boton titulo="Agregar usuario" icono="mas" variante="secundario" onPress={() => setCreando(true)} />
      )}
    </Tarjeta>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  fila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  suave: {
    fontSize: 14,
  },
  formulario: {
    gap: 12,
  },
  campoGrupo: {
    gap: 6,
  },
  campoEtiqueta: {
    fontSize: 13,
    fontWeight: '700',
  },
  campo: {
    minHeight: 48,
    borderRadius: Radio.medio,
    borderWidth: 1,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  mensaje: {
    padding: 12,
    borderRadius: Radio.medio,
  },
  mensajeTexto: {
    fontSize: 14,
    fontWeight: '600',
    lineHeight: 19,
  },
  lista: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radio.medio,
    overflow: 'hidden',
  },
  filaUsuario: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  nombre: {
    fontSize: 15,
    fontWeight: '700',
  },
  detalle: {
    fontSize: 13,
  },
  botonBorrar: {
    width: 40,
    height: 40,
    borderRadius: Radio.chico,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
