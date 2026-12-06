import { Boton } from '@/components/ui/Botones';
import { Card } from '@/components/ui/Card';
import { Columnas } from '@/components/ui/Columnas';
import { ESPACIO_FINAL_PESTANAS, estiloContenido, useAcomodo } from '@/hooks/useAcomodo';
import { useAplicarAjuste, useDispositivo, type AjusteRiego } from '@/hooks/useTelemetria';
import { usePermisos } from '@/hooks/usePermisos';
import { useTema } from '@/hooks/useTema';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useState, type ComponentProps } from 'react';
import { RefreshControl, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import {
  numero,
  RANGOS,
  textoInicial,
  validarHumedad,
  validarLampara,
  validarVentilador,
} from '../../../utils/ajustesRiego';
import { hapticoError, hapticoExito } from '../../../utils/haptico';
import { MENSAJE_SIN_RED, useSinRed } from '../../../services/offline/conexion';
import { MENSAJE_SIN_PERMISO } from '../../../utils/permisos';
import { SIN_DATO } from '../../../utils/valoresSensor';

type Icono = ComponentProps<typeof MaterialCommunityIcons>['name'];

/**
 * Ajustes del riego conectados a la Raspberry: humedad mínima, riego automático, ventilador y lámpara.
 * Los valores salen del comando "estado" y se guardan en ajustes.json de la Pi. Solo admin los cambia.
 */
export default function Ajustes() {
  const tema = useTema();
  const dispositivo = useDispositivo();
  const { puedeAjustar } = usePermisos();
  const d = dispositivo.data;
  // Sin red del teléfono los ajustes guardados se ven, pero no se cambian (las órdenes no se encolan)
  const sinRed = useSinRed();
  const conectada = !sinRed && d?.respondeComandos === true;
  const editable = puedeAjustar && conectada;
  const acomodo = useAcomodo();

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tema.surface }}
      contentContainerStyle={estiloContenido(acomodo, { abajo: ESPACIO_FINAL_PESTANAS })}
      refreshControl={
        <RefreshControl refreshing={dispositivo.isRefetching} onRefresh={() => void dispositivo.refetch()} tintColor={tema.primary} />
      }
    >
      <View>
        <Text className="text-headline-sm text-on-surface">Ajustes del riego</Text>
        <Text className="text-body-sm text-on-surface-variant">
          Se guardan en la Raspberry y se conservan aunque se reinicie.
        </Text>
      </View>

      {!puedeAjustar && (
        <Aviso texto={`Solo un administrador puede cambiar estos ajustes. ${MENSAJE_SIN_PERMISO}.`} />
      )}
      {sinRed && <Aviso texto={`${MENSAJE_SIN_RED}.`} />}
      {!sinRed && dispositivo.isSuccess && !conectada && (
        <Aviso texto="La Raspberry no contestó: no se pueden leer ni cambiar los ajustes hasta que se conecte." />
      )}
      {dispositivo.isError && <Aviso texto={dispositivo.error.message} />}

      {/* En horizontal o tablet: dos columnas */}
      <Columnas>
        <ModoAutomatico activo={d?.modoAuto ?? null} editable={editable} paro={d?.paroEmergencia === true} />

        <Seccion
          // Se reinicia el formulario cuando la Raspberry reporta otro valor
          key={`h-${d?.humedadMinima}`}
          icono="water-percent"
          titulo="Humedad mínima del suelo"
          descripcion={
            d?.humedadObjetivo != null
              ? `Riega cuando baja de este valor, hasta ${Math.round(d.humedadObjetivo)} %.`
              : 'Riega cuando la humedad baja de este valor.'
          }
          editable={editable}
          campos={[{ etiqueta: 'Mínima', unidad: '%', inicial: d?.humedadMinima }]}
          ayuda={`${RANGOS.humedadMinima.min} a ${RANGOS.humedadMinima.max} %`}
          validar={([h]) => validarHumedad(h)}
          ajuste={([h]) => ({ tipo: 'umbral', humedadMinima: Math.round(h) })}
        />

        <Seccion
          key={`v-${d?.ventiladorEncenderC}-${d?.ventiladorApagarC}`}
          icono="fan"
          titulo="Ventilador automático"
          descripcion="Enciende con calor y apaga cuando baja la temperatura."
          editable={editable}
          campos={[
            { etiqueta: 'Encender a', unidad: '°C', inicial: d?.ventiladorEncenderC },
            { etiqueta: 'Apagar a', unidad: '°C', inicial: d?.ventiladorApagarC },
          ]}
          ayuda={`Encender ${RANGOS.ventiladorEncender.min}–${RANGOS.ventiladorEncender.max} °C; apagar al menos ${RANGOS.ventiladorMargen} °C abajo`}
          validar={([on, off]) => validarVentilador(on, off)}
          ajuste={([on, off]) => ({ tipo: 'ventilador', encenderC: on, apagarC: off })}
        />

        <Seccion
          key={`l-${d?.lamparaEncenderLux}-${d?.lamparaApagarLux}`}
          icono="lightbulb-on-outline"
          titulo="Lámpara automática"
          descripcion="Enciende con poca luz y apaga cuando ya hay suficiente (sensor BH1750)."
          editable={editable}
          campos={[
            { etiqueta: 'Encender abajo de', unidad: 'lx', inicial: d?.lamparaEncenderLux },
            { etiqueta: 'Apagar arriba de', unidad: 'lx', inicial: d?.lamparaApagarLux },
          ]}
          ayuda={`Una habitación iluminada tiene ~300 lx. Apagar al menos ${RANGOS.lamparaMargen} lx arriba de encender`}
          validar={([on, off]) => validarLampara(on, off)}
          ajuste={([on, off]) => ({ tipo: 'lampara', encenderLux: Math.round(on), apagarLux: Math.round(off) })}
        />
      </Columnas>
    </ScrollView>
  );
}

function Aviso({ texto }: { texto: string }) {
  return (
    <View className="rounded-xl bg-tertiary-container px-3 py-2.5" accessibilityRole="alert">
      <Text className="text-body-sm text-on-tertiary-container">{texto}</Text>
    </View>
  );
}

function ModoAutomatico({ activo, editable, paro }: { activo: boolean | null; editable: boolean; paro: boolean }) {
  const tema = useTema();
  const aplicar = useAplicarAjuste();
  const [mensaje, setMensaje] = useState<string | null>(null);

  return (
    <Card className="gap-2">
      <View className="flex-row items-center gap-2">
        <MaterialCommunityIcons name="robot-outline" size={20} color={tema.primary} />
        <View className="flex-1">
          <Text className="text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
            Riego automático
          </Text>
          <Text className="text-body-sm text-on-surface-variant">
            {activo === null ? SIN_DATO : activo ? 'Activado: riega solo por humedad' : 'Pausado: solo riego manual'}
          </Text>
        </View>
        <Switch
          value={activo === true}
          disabled={!editable || activo === null || aplicar.isPending}
          onValueChange={(valor) => {
            setMensaje(null);
            aplicar
              .mutateAsync({ tipo: 'modoAuto', activo: valor })
              .then((m) => {
                hapticoExito();
                setMensaje(m);
              })
              .catch(() => hapticoError());
          }}
          trackColor={{ false: tema.surfaceContainerHighest, true: tema.primary }}
          accessibilityLabel="Riego automático"
        />
      </View>
      {aplicar.isPending && <Text className="text-body-sm text-on-surface-variant">Aplicando…</Text>}
      {paro && (
        <Text className="text-body-sm text-error">
          Hay un paro de emergencia: activar el riego automático también lo quita.
        </Text>
      )}
      {mensaje && <Text className="text-body-sm text-primary">{mensaje}</Text>}
      {aplicar.error && <Text className="text-body-sm text-error">{aplicar.error.message}</Text>}
    </Card>
  );
}

interface Campo {
  etiqueta: string;
  unidad: string;
  inicial: number | undefined;
}

function Seccion({
  icono,
  titulo,
  descripcion,
  campos,
  ayuda,
  editable,
  validar,
  ajuste,
}: {
  icono: Icono;
  titulo: string;
  descripcion: string;
  campos: Campo[];
  ayuda: string;
  editable: boolean;
  validar: (valores: number[]) => string | undefined;
  ajuste: (valores: number[]) => AjusteRiego;
}) {
  const tema = useTema();
  const aplicar = useAplicarAjuste();
  const [textos, setTextos] = useState(() => campos.map((c) => textoInicial(c.inicial)));
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const cambiado = campos.some((c, i) => textos[i] !== textoInicial(c.inicial));

  function guardar() {
    const valores = textos.map(numero);
    const problema = validar(valores);
    setMensaje(null);
    setError(problema ?? null);
    if (problema) {
      hapticoError();
      return;
    }
    aplicar
      .mutateAsync(ajuste(valores))
      .then((m) => {
        hapticoExito();
        setMensaje(m);
      })
      .catch((e) => {
        hapticoError();
        setError(e instanceof Error ? e.message : 'No se pudo guardar el ajuste.');
      });
  }

  return (
    <Card className="gap-2">
      <View className="flex-row items-center gap-2">
        <MaterialCommunityIcons name={icono} size={20} color={tema.primary} />
        <Text className="flex-1 text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
          {titulo}
        </Text>
      </View>
      <Text className="text-body-sm text-on-surface-variant">{descripcion}</Text>

      <View className="flex-row gap-2">
        {campos.map((c, i) => (
          <View key={c.etiqueta} className="min-w-0 flex-1">
            <Text className="mb-1 text-label-md text-on-surface-variant">
              {c.etiqueta} ({c.unidad})
            </Text>
            {editable ? (
              <TextInput
                value={textos[i]}
                onChangeText={(t) => setTextos((v) => v.map((x, j) => (j === i ? t : x)))}
                keyboardType="decimal-pad"
                placeholder={SIN_DATO}
                accessibilityLabel={`${titulo}: ${c.etiqueta} en ${c.unidad}`}
                className="rounded-xl bg-surface-container-low px-3 py-2.5 text-body-md text-on-surface min-h-[44px]"
                placeholderTextColor={tema.onSurfaceVariant}
              />
            ) : (
              <Text className="text-title-md text-on-surface" accessibilityLabel={`${titulo}: ${c.etiqueta}`}>
                {c.inicial == null ? SIN_DATO : `${c.inicial} ${c.unidad}`}
              </Text>
            )}
          </View>
        ))}
      </View>

      {editable && <Text className="text-[11px] text-on-surface-variant">{ayuda}</Text>}
      {error && <Text className="text-body-sm text-error">{error}</Text>}
      {mensaje && <Text className="text-body-sm text-primary">{mensaje}</Text>}
      {editable && (
        <Boton
          texto={aplicar.isPending ? 'Aplicando…' : 'Guardar en la Raspberry'}
          variante="secundario"
          onPress={guardar}
          cargando={aplicar.isPending}
          deshabilitado={!cambiado}
        />
      )}
    </Card>
  );
}
