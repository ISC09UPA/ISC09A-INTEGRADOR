import { CampoContrasena } from '@/components/auth/CampoContrasena';

import { Confirmar } from '@/components/Confirmar';
import { Columnas } from '@/components/ui/Columnas';
import { ORIENTACIONES, estiloContenido, useAcomodo, useBordesSeguros } from '@/hooks/useAcomodo';
import { Skeleton, Vacio } from '@/components/ui/Estados';
import { MaterialIcons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usuariosService } from '../../../services';
import { useSesion } from '../../../store/useSesionStore';
import type { Rol, Usuario } from '../../../types';
import { hapticoError, hapticoExito, hapticoToque } from '../../../utils/haptico';
import { esAdmin as rolEsAdmin, NOMBRE_ROL, ROLES } from '../../../utils/permisos';
import { useTema } from '@/hooks/useTema';

const ICONO_ROL: Record<Rol, keyof typeof MaterialIcons.glyphMap> = {
  admin: 'admin-panel-settings',
  operador: 'engineering',
  visitante: 'visibility',
};

const DESCRIPCION_ROL: Record<Rol, string> = {
  admin: 'Admin · Control total',
  operador: 'Operador · Ve y controla',
  visitante: 'Visitante · Solo ver',
};

/** Chip de rol reutilizable. */
function ChipRol({ rol }: { rol: Rol }) {
  const fondo =
    rol === 'admin' ? 'bg-primary-container' : rol === 'operador' ? 'bg-secondary-container' : 'bg-surface-container';
  const color =
    rol === 'admin'
      ? 'text-on-primary-container'
      : rol === 'operador'
        ? 'text-on-secondary-container'
        : 'text-on-surface-variant';

  return (
    <Text className={`rounded-full px-2 py-0.5 self-start ${fondo} ${color} text-label-sm font-semibold`}>
      {DESCRIPCION_ROL[rol]}
    </Text>
  );
}

/** Selector de los 3 roles (visitante, operador, admin). */
function SelectorRol({
  valor,
  onCambiar,
  deshabilitado = false,
  nombreUsuario,
}: {
  valor: Rol;
  onCambiar: (rol: Rol) => void;
  deshabilitado?: boolean;
  nombreUsuario?: string;
}) {
  const tema = useTema();
  return (
    <View className="flex-row gap-2" accessibilityRole="radiogroup">
      {ROLES.map((r) => {
        const activo = valor === r;
        return (
          <Pressable
            key={r}
            onPress={() => {
              if (activo || deshabilitado) return;
              hapticoToque();
              onCambiar(r);
            }}
            disabled={deshabilitado}
            className={`min-h-[44px] flex-1 items-center justify-center gap-1 rounded-xl py-2 ${activo ? 'bg-primary-container' : 'bg-surface-container-low'} ${deshabilitado ? 'opacity-50' : ''}`}
            accessibilityRole="radio"
            accessibilityState={{ selected: activo, disabled: deshabilitado }}
            accessibilityLabel={nombreUsuario ? `Rol ${NOMBRE_ROL[r]} para ${nombreUsuario}` : `Rol ${NOMBRE_ROL[r]}`}
          >
            <MaterialIcons
              name={ICONO_ROL[r]}
              size={18}
              color={activo ? tema.onPrimaryContainer : tema.onSurfaceVariant}
            />
            <Text
              className={`text-label-md font-semibold ${activo ? 'text-on-primary-container' : 'text-on-surface-variant'}`}
            >
              {NOMBRE_ROL[r]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

interface Props {
  visible: boolean;
  onClose: () => void;
  onGuardar: (nombre: string, email: string, contrasena: string, rol: Rol) => Promise<unknown>;
}

/** Modal para crear un nuevo usuario (solo admin). */
function ModalCrear({ visible, onClose, onGuardar }: Props) {
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [rol, setRol] = useState<Rol>('operador');
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const bordes = useBordesSeguros();

  const guardar = async () => {
    if (!nombre.trim() || !email.trim()) {
      setError('Nombre y correo son obligatorios.');
      return;
    }
    if (contrasena.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }

    setOcupado(true);

    try {
      await onGuardar(nombre.trim(), email.trim(), contrasena, rol);
      hapticoExito();
      setNombre('');
      setEmail('');
      setContrasena('');
      setRol('operador');
      setError(null);
      onClose();
    } catch (e) {
      hapticoError();
      setError(e instanceof Error ? e.message : 'No se pudo crear el usuario.');
    } finally {
      setOcupado(false);
    }
  };

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose} supportedOrientations={ORIENTACIONES}>
      <View className="flex-1 bg-black/50" style={bordes}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 16 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="w-full max-w-[340px] rounded-2xl bg-surface-container-lowest p-4">
            <Text className="text-title-md text-on-surface">Añadir usuario</Text>
            <Text className="text-label-sm text-on-surface-variant">
              Visitante solo ve; operador también controla el invernadero; admin además gestiona usuarios.
            </Text>

            <TextInput
              value={nombre}
              onChangeText={(t) => setNombre(t)}
              placeholder="Nombre completo"
              className="mt-3 rounded-xl border border-outline-variant px-3 py-3 text-body-md text-on-surface"
              accessibilityLabel="Nombre del usuario"
            />

            <TextInput
              value={email}
              onChangeText={(t) => setEmail(t)}
              placeholder="correo@ejemplo.com"
              autoCapitalize="none"
              keyboardType="email-address"
              className="mt-2 rounded-xl border border-outline-variant px-3 py-3 text-body-md text-on-surface"
              accessibilityLabel="Correo del usuario"
            />

            <CampoContrasena
              valor={contrasena}
              onCambiar={setContrasena}
              placeholder="Contraseña inicial (mín. 8 caracteres)"
              autoComplete="new-password"
              maxLength={128}
              variante="borde"
              className="mt-2"
              accessibilityLabel="Contraseña inicial del usuario"
            />

            <View className="mt-3">
              <SelectorRol valor={rol} onCambiar={setRol} />
            </View>

            {error && <Text className="mt-2 text-body-sm text-error">{error}</Text>}

            <View className="mt-4 flex-row gap-2">
              <Pressable
                onPress={onClose}
                className="min-h-[48px] flex-1 items-center justify-center rounded-xl bg-surface-container"
                accessibilityRole="button"
              >
                <Text className="text-label-lg font-semibold text-on-surface">Cancelar</Text>
              </Pressable>

              <Pressable
                onPress={() => void guardar()}
                disabled={ocupado}
                className={`min-h-[48px] flex-1 items-center justify-center rounded-xl bg-primary ${ocupado ? 'opacity-50' : ''}`}
                accessibilityRole="button"
              >
                <Text className="text-label-lg font-semibold text-on-primary">
                  {ocupado ? 'Guardando…' : 'Guardar'}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

export default function AdminUsuarios() {
  const tema = useTema();
  const insets = useSafeAreaInsets();
  const bordes = useBordesSeguros();
  const acomodo = useAcomodo(false);

  const { usuario } = useSesion();
  const esAdmin = rolEsAdmin(usuario?.rol);
  const consultas = useQueryClient();

  const usuarios = useQuery({
    queryKey: ['usuarios'],
    queryFn: usuariosService.listarUsuarios,
  });

  const [crearVisible, setCrearVisible] = useState(false);
  const [aEliminar, setAEliminar] = useState<Usuario | null>(null);

  const crear = useMutation({
    mutationFn: (entrada: { nombre: string; email: string; contrasena: string; rol: Rol }) =>
      usuariosService.crearUsuario(entrada.nombre, entrada.email, entrada.contrasena, entrada.rol),
    onSuccess: () => void consultas.invalidateQueries({ queryKey: ['usuarios'] }),
  });

  const cambiarRol = useMutation({
    mutationFn: ({ id, rol }: { id: string; rol: Rol }) =>
      usuariosService.editarRol(id, rol),
    onSuccess: () => void consultas.invalidateQueries({ queryKey: ['usuarios'] }),
  });

  const eliminar = useMutation({
    mutationFn: usuariosService.eliminarUsuario,
    onSuccess: () => {
      hapticoExito();
      setAEliminar(null);
      void consultas.invalidateQueries({ queryKey: ['usuarios'] });
    },
  });

  if (!esAdmin) {
    return (
      <View
        className="flex-1 bg-surface"
        style={bordes}
      >
        <View className="flex-row items-center px-2 pt-2">
          <Pressable
            onPress={() => router.back()}
            accessibilityLabel="Cerrar"
            className="h-10 w-10 items-center justify-center"
          >
            <MaterialIcons name="close" size={24} color={tema.onSurface} />
          </Pressable>
        </View>

        <View className="flex-1 items-center justify-center px-6">
          <MaterialIcons name="lock" size={40} color={tema.onSurfaceVariant} />
          <Text className="pt-3 text-title-md text-on-surface">
            Solo administradores
          </Text>
          <Text className="pt-1 text-center text-body-sm text-on-surface-variant">
            La gestión de usuarios está reservada al rol admin. Pide a un admin que actualice tu cuenta o consulta con él las reglas de acceso.
          </Text>
        </View>
      </View>
    );
  }

  if (usuarios.isLoading) {
    return (
      <View
        className="flex-1 bg-surface p-4"
        style={bordes}
      >
        <Skeleton alto={64} />
        <View style={{ height: 8 }} />
        <Skeleton alto={64} />
        <View style={{ height: 8 }} />
        <Skeleton alto={64} />
      </View>
    );
  }

  if (usuarios.isError || !usuarios.data) {
    return (
      <View
        className="flex-1 bg-surface p-4"
        style={bordes}
      >
        <Vacio
          titulo="No se pudieron cargar los usuarios"
          descripcion="Reintenta la sincronización con la capa de servicios."
          accionTexto="Reintentar"
          accionOn={() => void usuarios.refetch()}
        />
      </View>
    );
  }

  return (
    <View
      className="flex-1 bg-surface"
      style={bordes}
    >
      <ScrollView
        contentContainerStyle={estiloContenido(acomodo, { arriba: 8, abajo: insets.bottom + 24 })}
        showsVerticalScrollIndicator={false}
      >
        {/* El título se ajusta en varias líneas y deja lugar al botón (antes lo empujaba fuera de la pantalla) */}
        <View className="flex-row items-center justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text className="text-headline-md text-on-surface">
              Gestión de Usuarios
            </Text>
            <Text className="text-body-sm text-on-surface-variant">
              {usuarios.data.length} cuentas · los permisos dependen del rol
            </Text>
          </View>

          <Pressable
            onPress={() => {
              hapticoToque();
              setCrearVisible(true);
            }}
            className="shrink-0 flex-row items-center gap-1.5 rounded-xl bg-primary px-3 py-2.5 min-h-[44px]"
            accessibilityRole="button"
            accessibilityLabel="Añadir usuario"
          >
            <MaterialIcons name="person-add" size={18} color={tema.onPrimary} />
            <Text className="text-label-md font-semibold text-on-primary">
              Añadir
            </Text>
          </Pressable>
        </View>

        {cambiarRol.error && (
          <Text className="text-body-sm text-error">
            No se pudo cambiar el rol: {cambiarRol.error.message}
          </Text>
        )}

        {/* En horizontal o tablet: dos columnas */}
        <Columnas separacion={8}>
          {usuarios.data.map((u) => {
            const esYo = u.id === usuario?.id;

            return (
              <View
                key={u.id}
                className="rounded-xl bg-surface-container-lowest p-space-md shadow-sm"
              >
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  <View className="min-w-0 flex-1 flex-row items-center gap-2" style={{ minWidth: 180 }}>
                    <View className="h-10 w-10 items-center justify-center rounded-full bg-primary">
                      <Text className="text-[13px] font-semibold text-on-primary">
                        {u.nombre.slice(0, 2).toUpperCase()}
                      </Text>
                    </View>

                    <View className="min-w-0 flex-1 flex-col">
                      <View className="flex-row items-center gap-1">
                        <Text className="shrink text-title-sm text-on-surface">
                          {u.nombre}
                        </Text>
                        {esYo && (
                          <View className="rounded-full bg-surface-container px-2 py-0.5">
                            <Text className="text-label-sm text-on-surface-variant">
                              Tú
                            </Text>
                          </View>
                        )}
                      </View>

                      <Text className="text-label-sm text-on-surface-variant">
                        {u.email}
                      </Text>
                    </View>
                  </View>

                  <ChipRol rol={u.rol} />
                </View>

                {esYo ? (
                  <Text className="pt-2 text-body-sm text-on-surface-variant">
                    No puedes cambiar tu propio rol ni eliminar tu cuenta: pídeselo a otro administrador.
                  </Text>
                ) : (
                  <View className="flex-row items-stretch gap-2 pt-3">
                    <View className="flex-1">
                      <SelectorRol
                        valor={u.rol}
                        nombreUsuario={u.nombre}
                        deshabilitado={cambiarRol.isPending}
                        onCambiar={(rol) => void cambiarRol.mutateAsync({ id: u.id, rol }).catch(() => undefined)}
                      />
                    </View>

                    <Pressable
                      onPress={() => {
                        hapticoToque();
                        setAEliminar(u);
                      }}
                      className="min-h-[44px] w-14 items-center justify-center rounded-xl bg-error-container py-2"
                      accessibilityRole="button"
                      accessibilityLabel={`Eliminar usuario ${u.nombre}`}
                    >
                      <MaterialIcons
                        name="person-remove"
                        size={18}
                        color={tema.onErrorContainer}
                      />
                    </Pressable>
                  </View>
                )}
              </View>
            );
          })}
        </Columnas>
      </ScrollView>

      <ModalCrear
        visible={crearVisible}
        onClose={() => setCrearVisible(false)}
        onGuardar={(n, e, c, r) =>
          crear.mutateAsync({ nombre: n, email: e, contrasena: c, rol: r })
        }
      />

      <Confirmar
        visible={aEliminar !== null}
        titulo="Eliminar usuario"
        descripcion={`¿Eliminar la cuenta de "${aEliminar?.nombre}"? Ya no podrá iniciar sesión.`}
        textoConfirmar="Eliminar"
        peligroso
        onCancelar={() => setAEliminar(null)}
        onConfirmar={() => aEliminar && void eliminar.mutateAsync(aEliminar.id)}
      />
    </View>
  );
}
