import { Boton } from '@/components/ui/Botones';
import { Card } from '@/components/ui/Card';
import { ErrorConReintento } from '@/components/ui/Estados';
import { useMediciones, useRegistrarMedicion } from '@/hooks/useTelemetria';
import { usePermisos } from '@/hooks/usePermisos';
import { useTema } from '@/hooks/useTema';
import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { estiloCentrado, useBordesSeguros } from '@/hooks/useAcomodo';
import { hapticoExito } from '../../utils/haptico';
import { MENSAJE_EN_COLA } from '../../services/offline';
import { MENSAJE_SIN_PERMISO } from '../../utils/permisos';

const FECHA_REGEXP = /^\d{4}-\d{2}-\d{2}$/;

/** Fecha local de hoy en formato yyyy-MM-dd. */
function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface Errores {
  fecha?: string;
  altura?: string;
  hojas?: string;
}

/**
 * Registrar medición: altura y número de hojas de la planta. El modelo de Azure ML las usa
 * para estimar el crecimiento (se necesitan al menos 2 de días distintos).
 */
export default function Mediciones() {
  const tema = useTema();
  const insets = useSafeAreaInsets();
  const bordes = useBordesSeguros();
  const mediciones = useMediciones();
  const registrar = useRegistrarMedicion();
  const { puedeControlar } = usePermisos();

  const [fecha, setFecha] = useState(hoy());
  const [altura, setAltura] = useState('');
  const [hojas, setHojas] = useState('');
  const [errores, setErrores] = useState<Errores>({});
  const [guardada, setGuardada] = useState<string | null>(null);

  async function guardar() {
    const alturaCm = Number(altura.replace(',', '.'));
    const numHojas = Number(hojas);
    const nuevos: Errores = {};
    if (!FECHA_REGEXP.test(fecha) || Number.isNaN(Date.parse(fecha))) {
      nuevos.fecha = 'Usa el formato AAAA-MM-DD.';
    } else if (fecha > hoy()) {
      nuevos.fecha = 'La fecha no puede ser futura.';
    }
    if (!(alturaCm > 0 && alturaCm <= 500)) nuevos.altura = 'Escribe la altura en cm (0.1 a 500).';
    if (!Number.isInteger(numHojas) || numHojas < 0) nuevos.hojas = 'Escribe un número entero de hojas.';
    setErrores(nuevos);
    setGuardada(null);
    if (Object.keys(nuevos).length > 0) return;

    try {
      const resultado = await registrar.mutateAsync({ fecha, alturaCm, hojas: numHojas });
      hapticoExito();
      setGuardada(resultado.estado === 'en_cola' ? MENSAJE_EN_COLA.medicion : `Medición del ${fecha} guardada.`);
      setAltura('');
      setHojas('');
    } catch {
      // el error se muestra abajo con registrar.error
    }
  }

  const lista = [...(mediciones.data ?? [])].reverse();

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-surface"
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={bordes}
    >
      <View className="h-16 flex-row items-center gap-2 px-gutter-mobile pt-2">
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Volver"
          className="h-10 w-10 items-center justify-center rounded-full bg-surface-container-low"
        >
          <MaterialIcons name="arrow-back" size={22} color={tema.onSurface} />
        </Pressable>
        <Text className="text-title-md text-on-surface" style={{ fontWeight: '600' }}>
          Registrar medición
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{ ...estiloCentrado(640), padding: 16, paddingBottom: 32 + insets.bottom, gap: 12 }}
        keyboardShouldPersistTaps="handled"
      >
        <Card className="gap-3">
          <Text className="text-body-sm text-on-surface-variant">
            Mide la planta una vez al día (altura desde el sustrato hasta la punta y número de hojas).
            Con 2 mediciones de días distintos y ~8 días de lecturas la predicción usa tus datos reales.
          </Text>

          <Campo
            etiqueta="Fecha (AAAA-MM-DD)"
            value={fecha}
            onChangeText={setFecha}
            error={errores.fecha}
            autoCapitalize="none"
            colorPlaceholder={tema.onSurfaceVariant}
          />
          <Campo
            etiqueta="Altura (cm)"
            value={altura}
            onChangeText={setAltura}
            error={errores.altura}
            keyboardType="decimal-pad"
            placeholder="Ej. 24.5"
            colorPlaceholder={tema.onSurfaceVariant}
          />
          <Campo
            etiqueta="Número de hojas"
            value={hojas}
            onChangeText={setHojas}
            error={errores.hojas}
            keyboardType="number-pad"
            placeholder="Ej. 18"
            colorPlaceholder={tema.onSurfaceVariant}
          />

          <Boton
            texto="Guardar medición"
            onPress={() => void guardar()}
            cargando={registrar.isPending}
            deshabilitado={!puedeControlar}
          />
          {!puedeControlar && (
            <Text className="text-body-sm text-on-surface-variant">
              {MENSAJE_SIN_PERMISO} para registrar mediciones.
            </Text>
          )}

          {guardada && <Text className="text-body-sm text-primary">{guardada}</Text>}
          {registrar.error && (
            <Text className="text-body-sm text-error">{registrar.error.message}</Text>
          )}
        </Card>

        <Text className="text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
          Mediciones registradas
        </Text>

        {mediciones.isError && (
          <ErrorConReintento
            mensaje={mediciones.error.message}
            intentarDeNuevo={() => void mediciones.refetch()}
          />
        )}
        {mediciones.isLoading && (
          <Text className="text-body-sm text-on-surface-variant">Cargando…</Text>
        )}
        {mediciones.isSuccess && lista.length === 0 && (
          <Text className="text-body-sm text-on-surface-variant">Todavía no hay mediciones.</Text>
        )}
        {lista.map((m) => (
          <Card key={m.id} className="flex-row items-center justify-between gap-3">
            <Text className="shrink text-body-md text-on-surface">{m.fecha}</Text>
            <Text className="shrink text-right text-body-md text-on-surface" style={{ fontWeight: '600' }}>
              {m.alturaCm} cm · {m.hojas} hojas
            </Text>
          </Card>
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

interface CampoProps extends TextInputProps {
  etiqueta: string;
  error?: string;
  colorPlaceholder: string;
}

function Campo({ etiqueta, error, colorPlaceholder, ...props }: CampoProps) {
  return (
    <View>
      <Text className="mb-1 text-label-lg text-on-surface-variant">{etiqueta}</Text>
      <TextInput
        accessibilityLabel={etiqueta}
        placeholderTextColor={colorPlaceholder}
        className={`rounded-xl bg-surface-container-low px-4 py-3 text-body-md text-on-surface min-h-[48px] ${error ? 'border border-error' : ''}`}
        {...props}
      />
      {error && <Text className="text-label-md text-error">{error}</Text>}
    </View>
  );
}
