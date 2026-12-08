import { Card } from '@/components/ui/Card';
import { useHistorialDiario } from '@/hooks/useTelemetria';
import { useTema } from '@/hooks/useTema';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { DiaHistorial } from '../../../services/telemetriaService';

type Serie = 'humedad' | 'temperatura' | 'luz' | 'aguaMl';

const SERIES: { clave: Serie; nombre: string; unidad: string }[] = [
  { clave: 'humedad', nombre: 'Humedad', unidad: '%' },
  { clave: 'temperatura', nombre: 'Temp.', unidad: '°C' },
  { clave: 'luz', nombre: 'Luz', unidad: 'lx' },
  { clave: 'aguaMl', nombre: 'Agua', unidad: 'mL' },
];

const ALTURA_GRAFICA = 96;
const DIAS = 14;

/** Gráfica de barras con el promedio por día de los últimos 14 días (datos reales de la API). */
export function HistorialCard() {
  const tema = useTema();
  const consulta = useHistorialDiario(DIAS);
  const [serie, setSerie] = useState<Serie>('humedad');
  const info = SERIES.find((s) => s.clave === serie)!;

  const dias = consulta.data ?? [];
  const valores = dias.map((d) => valorDe(d, serie));
  const maximo = Math.max(1, ...valores.map((v) => v ?? 0));
  const conDatos = valores.filter(
    (v): v is number => v !== null && (serie !== 'aguaMl' || v > 0),
  );
  const promedio = conDatos.length
    ? conDatos.reduce((a, b) => a + b, 0) / conDatos.length
    : null;

  return (
    <Card className="gap-2">
      <View className="flex-row flex-wrap items-center justify-between gap-x-2">
        <Text className="text-title-sm text-on-surface" style={{ fontWeight: '600' }}>
          Historial {DIAS} días
        </Text>
        <Text className="text-body-sm text-on-surface-variant">
          {promedio === null ? 'sin datos' : `prom. ${formatear(promedio, serie)} ${info.unidad}`}
        </Text>
      </View>

      <View className="flex-row flex-wrap gap-1">
        {SERIES.map((s) => {
          const activa = s.clave === serie;
          return (
            <Pressable
              key={s.clave}
              onPress={() => setSerie(s.clave)}
              accessibilityRole="button"
              accessibilityState={{ selected: activa }}
              className="rounded-full px-3 py-1"
              style={{ backgroundColor: activa ? tema.primary : tema.surfaceContainerHigh }}
            >
              <Text style={{ fontSize: 12, color: activa ? tema.onPrimary : tema.onSurfaceVariant }}>
                {s.nombre}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {consulta.isLoading && (
        <Text className="text-body-sm text-on-surface-variant">Cargando historial…</Text>
      )}
      {consulta.isError && (
        <Pressable onPress={() => void consulta.refetch()} accessibilityRole="button">
          <Text className="text-body-sm text-error">
            {consulta.error.message} · Toca para reintentar
          </Text>
        </Pressable>
      )}

      {dias.length > 0 && (
        <>
          <View
            className="flex-row items-end gap-1"
            style={{ height: ALTURA_GRAFICA }}
            accessibilityLabel={`Gráfica de ${info.nombre} por día`}
          >
            {dias.map((d, i) => {
              const v = valores[i];
              const alto = v === null ? 2 : Math.max(2, (v / maximo) * ALTURA_GRAFICA);
              return (
                <View
                  key={d.dia}
                  className="flex-1 rounded-t"
                  style={{
                    height: alto,
                    backgroundColor: v === null ? tema.surfaceContainerHighest : tema.primary,
                  }}
                />
              );
            })}
          </View>
          <View className="flex-row justify-between">
            <Text className="text-[11px] text-on-surface-variant">{corta(dias[0].dia)}</Text>
            <Text className="text-[11px] text-on-surface-variant">
              {corta(dias[dias.length - 1].dia)}
            </Text>
          </View>
        </>
      )}
    </Card>
  );
}

function valorDe(d: DiaHistorial, serie: Serie): number | null {
  return serie === 'aguaMl' ? d.aguaMl : d[serie];
}

function formatear(valor: number, serie: Serie): string {
  return serie === 'temperatura' ? valor.toFixed(1) : Math.round(valor).toLocaleString('es-MX');
}

/** "2026-11-30" -> "30/11" */
function corta(dia: string): string {
  const [, m, d] = dia.split('-');
  return `${d}/${m}`;
}
