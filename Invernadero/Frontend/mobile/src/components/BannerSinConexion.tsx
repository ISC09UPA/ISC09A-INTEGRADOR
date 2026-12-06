import { MaterialIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTema } from '@/hooks/useTema';
import { ultimaActualizacion, usePendientes, useSinRed } from '../../services/offline';

/** "datos de hace 12 min" (o h / días si es más viejo); sin nada guardado, "sin datos guardados". */
export function antiguedad(ultima: number | null, ahora: number): string {
  if (ultima === null) return 'sin datos guardados';
  const min = Math.max(1, Math.floor((ahora - ultima) / 60_000));
  if (min < 60) return `datos de hace ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `datos de hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `datos de hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
}

function textoPendientes(n: number): string {
  return n === 1 ? '1 envío pendiente' : `${n} envíos pendientes`;
}

/**
 * Arriba de todas las pantallas: "Sin conexión · datos de hace X min" sin red, o los envíos que faltan mandar.
 * Ocupa el margen superior (barra de estado) y se lo quita a las pantallas para que no quede doble.
 */
export function ConBannerSinConexion({ activo, children }: { activo: boolean; children: ReactNode }) {
  const sinRed = useSinRed();
  const pendientes = usePendientes();
  const insets = useSafeAreaInsets();
  const visible = activo && (sinRed || pendientes > 0);
  const insetsPantallas = useMemo(() => (visible ? { ...insets, top: 0 } : insets), [visible, insets]);

  return (
    <View style={{ flex: 1 }}>
      {visible && (
        <BannerSinConexion
          sinRed={sinRed}
          pendientes={pendientes}
          margenSuperior={insets.top}
          margenIzquierdo={insets.left}
          margenDerecho={insets.right}
        />
      )}
      <SafeAreaInsetsContext.Provider value={insetsPantallas}>{children}</SafeAreaInsetsContext.Provider>
    </View>
  );
}

export function BannerSinConexion({
  sinRed,
  pendientes,
  margenSuperior = 0,
  margenIzquierdo = 0,
  margenDerecho = 0,
}: {
  sinRed: boolean;
  pendientes: number;
  margenSuperior?: number;
  /** Notch a los lados en horizontal. */
  margenIzquierdo?: number;
  margenDerecho?: number;
}) {
  const tema = useTema();
  const qc = useQueryClient();
  const [ahora, setAhora] = useState(() => Date.now());

  useEffect(() => {
    const reloj = setInterval(() => setAhora(Date.now()), 30_000);
    return () => clearInterval(reloj);
  }, []);

  const texto = sinRed
    ? `Sin conexión · ${antiguedad(ultimaActualizacion(qc), ahora)}${pendientes > 0 ? ` · ${textoPendientes(pendientes)}` : ''}`
    : `Enviando ${textoPendientes(pendientes)}…`;

  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="flex-row items-center gap-2 pb-2"
      style={{
        paddingTop: margenSuperior + 8,
        paddingLeft: margenIzquierdo + 12,
        paddingRight: margenDerecho + 12,
        backgroundColor: sinRed ? tema.tertiaryContainer : tema.secondaryContainer,
      }}
    >
      <MaterialIcons
        name={sinRed ? 'cloud-off' : 'cloud-upload'}
        size={18}
        color={sinRed ? tema.onTertiaryContainer : tema.onSecondaryContainer}
      />
      <Text
        className="flex-1 text-label-md"
        style={{ fontWeight: '600', color: sinRed ? tema.onTertiaryContainer : tema.onSecondaryContainer }}
      >
        {texto}
      </Text>
    </View>
  );
}
