import { useState } from 'react';
import { Text, View } from 'react-native';

import { Boton } from '@/components/ui/Botones';
import { useTomarFoto } from '@/hooks/useTelemetria';
import { MENSAJE_SIN_RED } from '../../services/offline/conexion';
import { hapticoExito, hapticoToque } from '../../utils/haptico';
import { MENSAJE_SIN_PERMISO } from '../../utils/permisos';

/**
 * "Tomar foto": la Raspberry toma una foto al momento con la webcam y la sube (operador y admin, 1 por minuto).
 * Como los demás comandos, sin conexión (del teléfono o de la Raspberry) se desactiva y no se encola.
 */
export function BotonTomarFoto({
  online,
  sinRed,
  puedeControlar,
}: {
  online: boolean;
  sinRed: boolean;
  puedeControlar: boolean;
}) {
  const tomar = useTomarFoto();
  const [mensaje, setMensaje] = useState<string | null>(null);

  function tomarFoto() {
    hapticoToque();
    setMensaje(null);
    tomar
      .mutateAsync()
      .then((m) => {
        hapticoExito();
        setMensaje(m);
      })
      .catch(() => {});
  }

  const aviso = !puedeControlar
    ? `${MENSAJE_SIN_PERMISO} para tomar fotos.`
    : sinRed
      ? `${MENSAJE_SIN_RED}.`
      : !online
        ? 'La Raspberry está desconectada: no puede tomar fotos ahora.'
        : null;

  return (
    <View className="mt-2 gap-1">
      <Boton
        texto="Tomar foto"
        variante="secundario"
        onPress={tomarFoto}
        cargando={tomar.isPending}
        deshabilitado={!online || !puedeControlar}
      />
      {aviso && <Text className="text-[11px] text-on-surface-variant">{aviso}</Text>}
      {mensaje && !tomar.isError && <Text className="text-body-sm text-primary">{mensaje}</Text>}
      {tomar.error && <Text className="text-body-sm text-error">{tomar.error.message}</Text>}
    </View>
  );
}
