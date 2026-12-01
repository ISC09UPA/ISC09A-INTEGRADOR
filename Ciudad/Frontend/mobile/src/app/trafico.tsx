import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Chip, type TonoChip } from '@/components/cruce/chip';
import { Icono } from '@/components/cruce/icono';
import { Pantalla } from '@/components/cruce/pantalla';
import { Tarjeta } from '@/components/cruce/tarjeta';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { apiCruce, mensajeDeError } from '@/services/api-cruce';
import type { NivelTrafico, TraficoPublicoDto } from '@/types/cruce';
import { colorNivel, textoHora, textoNivel } from '@/utils/cruce';

/** Se vuelve a pedir el trafico cada tanto mientras la pantalla esta abierta. */
const REFRESCO_MS = 15_000;

const TONO_NIVEL: Record<NivelTrafico, TonoChip> = { bajo: 'exito', medio: 'aviso', alto: 'peligro' };

const TEXTO_COMPARACION = {
  menos: 'Hay menos tráfico de lo normal a esta hora.',
  normal: 'Es el tráfico normal para esta hora.',
  mas: 'Hay más tráfico de lo normal a esta hora.',
} as const;

/** Pestana "Trafico" del usuario normal (sin cuenta): ahora, lo que viene y la mejor hora para pasar. */
export default function TraficoScreen() {
  const c = useCruceTheme();
  const [datos, setDatos] = useState<TraficoPublicoDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    try {
      setDatos(await apiCruce.traficoPublico());
      setError(null);
    } catch (e) {
      setError(mensajeDeError(e));
    }
  }, []);

  useEffect(() => {
    void cargar();
    const id = setInterval(() => void cargar(), REFRESCO_MS);
    return () => clearInterval(id);
  }, [cargar]);

  const mejor = datos?.mejorHoraProxima ?? datos?.mejorHora ?? null;
  const maxHora = Math.max(1, ...(datos?.flujoPorHora.map((h) => h.promedio) ?? [1]));
  const maxAcceso = Math.max(1, ...(datos?.actual.accesos.map((a) => a.vehiculos) ?? [1]));

  return (
    <Pantalla titulo="Tráfico">
      {error && !datos ? (
        <Text accessibilityRole="alert" style={[styles.suave, { color: c.peligroTexto }]}>
          {error}
        </Text>
      ) : null}

      {!datos && !error ? (
        <View style={styles.cargando}>
          <ActivityIndicator color={c.acento} />
        </View>
      ) : null}

      {datos ? (
        <>
          <Tarjeta
            etiqueta="Ahora"
            titulo={`${datos.actual.total} vehículos`}
            accesorio={<Chip texto={`Tráfico ${textoNivel(datos.actual.nivel as NivelTrafico).toLowerCase()}`} tono={TONO_NIVEL[datos.actual.nivel as NivelTrafico]} punto />}>
            {datos.actual.comparadoConNormal ? (
              <Text style={[styles.suave, { color: c.textoSuave }]}>
                {TEXTO_COMPARACION[datos.actual.comparadoConNormal as keyof typeof TEXTO_COMPARACION]}
              </Text>
            ) : null}
            {datos.actual.accesos.map((a) => (
              <View key={a.numero} style={styles.filaAcceso}>
                <Text style={[styles.nombreAcceso, { color: c.texto }]}>{a.nombre}</Text>
                <View style={[styles.pista, { backgroundColor: c.superficieAlterna }]}>
                  <View
                    style={[
                      styles.barra,
                      { width: `${(a.vehiculos / maxAcceso) * 100}%`, backgroundColor: colorNivel(c, a.nivel as NivelTrafico) },
                    ]}
                  />
                </View>
                <Text style={[styles.cantidad, { color: c.textoSuave }]}>{a.vehiculos}</Text>
              </View>
            ))}
          </Tarjeta>

          <Tarjeta etiqueta="Lo que viene" titulo="Próxima hora">
            {datos.prediccion.aviso ? (
              <View style={[styles.aviso, { backgroundColor: c.avisoFondo }]}>
                <Icono nombre="alerta" color={c.avisoTexto} tamano={18} />
                <Text style={[styles.avisoTexto, { color: c.avisoTexto }]}>{datos.prediccion.aviso}</Text>
              </View>
            ) : null}
            {datos.prediccion.puntos.map((p) => (
              <View key={p.minutos} style={styles.filaPrediccion}>
                <Icono
                  nombre={p.tendencia === 'sube' ? 'sube' : p.tendencia === 'baja' ? 'baja' : 'estable'}
                  color={c.textoSuave}
                  tamano={18}
                />
                <Text style={[styles.nombreAcceso, { color: c.texto, flex: 1 }]}>
                  En {p.minutos} min · {p.hora}
                </Text>
                <Chip texto={textoNivel(p.nivel as NivelTrafico)} tono={TONO_NIVEL[p.nivel as NivelTrafico]} />
              </View>
            ))}
          </Tarjeta>

          {mejor ? (
            <Tarjeta etiqueta="Recomendación" titulo="Mejor hora para pasar">
              <Text style={[styles.grande, { color: c.acentoTexto }]}>{textoHora(mejor.hora)}</Text>
              <Text style={[styles.suave, { color: c.textoSuave }]}>
                {mejor.enHoras ? `Dentro de ${mejor.enHoras} ${mejor.enHoras === 1 ? 'hora' : 'horas'}. ` : ''}
                Suele haber tráfico {textoNivel(mejor.nivel as NivelTrafico).toLowerCase()}.
              </Text>
            </Tarjeta>
          ) : null}

          <Tarjeta etiqueta="Promedio" titulo="Tráfico por hora del día">
            <View style={styles.grafica} accessible accessibilityLabel="Gráfica del tráfico promedio por hora">
              {datos.flujoPorHora.map((h) => (
                <View key={h.hora} style={styles.columna}>
                  <View
                    style={[
                      styles.columnaBarra,
                      {
                        height: `${Math.max(3, (h.promedio / maxHora) * 100)}%`,
                        backgroundColor: datos.horasPico.includes(h.hora) ? c.peligro : colorNivel(c, h.nivel as NivelTrafico | null),
                      },
                    ]}
                  />
                </View>
              ))}
            </View>
            <View style={styles.ejeHoras}>
              {[0, 6, 12, 18, 23].map((h) => (
                <Text key={h} style={[styles.eje, { color: c.textoTenue }]}>
                  {textoHora(h)}
                </Text>
              ))}
            </View>
            {datos.horasPico.length > 0 ? (
              <Text style={[styles.suave, { color: c.textoSuave }]}>
                Horas con más tráfico: {datos.horasPico.map(textoHora).join(', ')}.
              </Text>
            ) : null}
          </Tarjeta>
        </>
      ) : null}
    </Pantalla>
  );
}

const styles = StyleSheet.create({
  cargando: { alignItems: 'center', paddingVertical: 40 },
  suave: { fontSize: 13, lineHeight: 18 },
  filaAcceso: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  nombreAcceso: { width: 76, fontSize: 14, fontWeight: '700' },
  pista: { flex: 1, height: 10, borderRadius: 5, overflow: 'hidden' },
  barra: { height: '100%', borderRadius: 5 },
  cantidad: { width: 28, textAlign: 'right', fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  aviso: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 12 },
  avisoTexto: { flex: 1, fontSize: 14, fontWeight: '600', lineHeight: 19 },
  filaPrediccion: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grande: { fontSize: 40, fontWeight: '800', letterSpacing: -1 },
  grafica: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 110 },
  columna: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  columnaBarra: { width: '100%', borderRadius: 3 },
  ejeHoras: { flexDirection: 'row', justifyContent: 'space-between' },
  eje: { fontSize: 11, fontWeight: '600' },
});
