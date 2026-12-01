import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { Boton } from '@/components/cruce/boton';
import { Chip, type TonoChip } from '@/components/cruce/chip';
import { Icono } from '@/components/cruce/icono';
import { Pantalla } from '@/components/cruce/pantalla';
import { RequiereSesion } from '@/components/cruce/requiere-sesion';
import { Segmentado } from '@/components/cruce/segmentado';
import { Tarjeta } from '@/components/cruce/tarjeta';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import { apiCruce, mensajeDeError } from '@/services/api-cruce';
import type { ComparativoDto, FlujoHoraDto, NivelTrafico, ResumenEstadisticasDto } from '@/types/cruce';
import { colorNivel, textoHora, textoNivel } from '@/utils/cruce';

/** Se vuelve a pedir el resumen cada tanto mientras la pantalla esta abierta. */
const REFRESCO_MS = 30_000;

const PERIODOS = [
  { valor: 1, etiqueta: 'Hoy' },
  { valor: 7, etiqueta: '7 días' },
  { valor: 30, etiqueta: '30 días' },
];

/**
 * Pestana "Estadisticas": lo que pide la rubrica de analisis de datos.
 * Trafico actual contra lo normal, prediccion de congestion a 15/30/60 min,
 * flujo por hora (horas pico y mejor hora para pasar), flujo por dia y el
 * comparativo de espera con temporizador fijo vs. algoritmo adaptativo.
 */
export default function EstadisticasScreen() {
  return (
    <RequiereSesion titulo="Estadísticas">
      <EstadisticasContenido />
    </RequiereSesion>
  );
}

function EstadisticasContenido() {
  const c = useCruceTheme();
  const [dias, setDias] = useState(7);
  const [resumen, setResumen] = useState<ResumenEstadisticasDto | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const diasActuales = useRef(dias);

  const cargar = useCallback(async (periodo: number) => {
    setCargando(true);
    try {
      const datos = await apiCruce.estadisticas(periodo);
      // si mientras tanto cambiaron el periodo, esta respuesta ya no sirve
      if (diasActuales.current === periodo) {
        setResumen(datos);
        setError(null);
      }
    } catch (e) {
      if (diasActuales.current === periodo) setError(mensajeDeError(e));
    } finally {
      if (diasActuales.current === periodo) setCargando(false);
    }
  }, []);

  useEffect(() => {
    diasActuales.current = dias;
    void cargar(dias);
    const intervalo = setInterval(() => void cargar(dias), REFRESCO_MS);
    return () => clearInterval(intervalo);
  }, [dias, cargar]);

  return (
    <Pantalla titulo="Estadísticas">
      <Segmentado etiqueta="Periodo analizado" opciones={PERIODOS} valor={dias} onCambio={setDias} />

      {error ? (
        <Tarjeta>
          <View style={styles.filaIcono}>
            <Icono nombre="alerta" color={c.peligroTexto} />
            <Text style={[styles.textoError, { color: c.peligroTexto }]}>{error}</Text>
          </View>
          <Boton titulo="Reintentar" variante="secundario" onPress={() => void cargar(dias)} cargando={cargando} />
        </Tarjeta>
      ) : null}

      {resumen === null ? (
        error ? null : (
          <Tarjeta>
            <View style={styles.centrado}>
              <ActivityIndicator color={c.acento} />
              <Text style={[styles.suave, { color: c.textoSuave }]}>Analizando el historial…</Text>
            </View>
          </Tarjeta>
        )
      ) : (
        <>
          {resumen.muestras === 0 ? <SinDatos /> : null}
          <TraficoActual resumen={resumen} />
          <Prediccion resumen={resumen} />
          <FlujoPorHora resumen={resumen} />
          <FlujoPorDia resumen={resumen} />
          <Comparativo comparativo={resumen.comparativo} />
          <Text style={[styles.pie, { color: c.textoTenue }]}>
            {resumen.muestras.toLocaleString('es-MX')} conteos analizados · horas de {resumen.zonaHoraria}
          </Text>
        </>
      )}
    </Pantalla>
  );
}

function tonoDe(nivel: NivelTrafico): TonoChip {
  return nivel === 'alto' ? 'peligro' : nivel === 'medio' ? 'aviso' : 'exito';
}

function SinDatos() {
  const c = useCruceTheme();
  return (
    <Tarjeta etiqueta="Sin historial" titulo="Aún no hay conteos de tráfico">
      <Text style={[styles.parrafo, { color: c.textoSuave }]}>
        Las estadísticas se arman con lo que manda la cámara. Mientras no esté la maqueta, llena el historial con el
        simulador (Embebidos/RaspberryPi/vision):
      </Text>
      <Text selectable style={[styles.codigo, { backgroundColor: c.superficieAlterna, color: c.texto }]}>
        python simular_trafico.py --historial 14 --en-vivo
      </Text>
    </Tarjeta>
  );
}

// ---------------------------------------------------------------------------

function TraficoActual({ resumen }: { resumen: ResumenEstadisticasDto }) {
  const c = useCruceTheme();
  const { actual } = resumen;
  const maximo = Math.max(1, ...actual.accesos.map((a) => a.vehiculos));

  let comparacion = 'Aún no hay historial de esta hora para comparar.';
  if (actual.comparadoConNormal && actual.promedioNormal !== null) {
    const normal = Math.round(actual.promedioNormal);
    comparacion =
      actual.comparadoConNormal === 'mas'
        ? `Más de lo normal: a esta hora suele haber ~${normal}.`
        : actual.comparadoConNormal === 'menos'
          ? `Menos de lo normal: a esta hora suele haber ~${normal}.`
          : `Lo normal para esta hora (~${normal}).`;
  }

  return (
    <Tarjeta etiqueta="En este momento" titulo="Tráfico actual" accesorio={<Chip texto={textoNivel(actual.nivel)} tono={tonoDe(actual.nivel)} punto />}>
      <View style={styles.filaGrande}>
        <Text style={[styles.numeroGrande, { color: c.texto }]}>{actual.total}</Text>
        <Text style={[styles.suave, styles.flex, { color: c.textoSuave }]}>vehículos en el cruce. {comparacion}</Text>
      </View>
      <View style={styles.lista}>
        {actual.accesos.map((a) => (
          <View key={a.numero} style={styles.filaBarra}>
            <Text style={[styles.nombreBarra, { color: c.texto }]}>{a.nombre}</Text>
            <View style={[styles.pista, { backgroundColor: c.superficieAlterna }]}>
              <View
                style={[styles.relleno, { width: `${(a.vehiculos / maximo) * 100}%`, backgroundColor: colorNivel(c, a.nivel) }]}
              />
            </View>
            <Text style={[styles.valorBarra, { color: c.textoSuave }]}>{a.vehiculos}</Text>
          </View>
        ))}
      </View>
    </Tarjeta>
  );
}

function Prediccion({ resumen }: { resumen: ResumenEstadisticasDto }) {
  const c = useCruceTheme();
  const { prediccion } = resumen;

  return (
    <Tarjeta etiqueta="Predicción a corto plazo" titulo="¿Qué viene?">
      {prediccion.aviso ? (
        <View style={[styles.aviso, { backgroundColor: c.peligroFondo }]}>
          <Icono nombre="alerta" color={c.peligroTexto} tamano={18} />
          <Text style={[styles.avisoTexto, { color: c.peligroTexto }]}>{prediccion.aviso}</Text>
        </View>
      ) : null}
      <View style={styles.columnas}>
        {prediccion.puntos.map((p) => (
          <View key={p.minutos} style={[styles.columna, { backgroundColor: c.superficieAlterna }]}>
            <Text style={[styles.columnaEtiqueta, { color: c.textoTenue }]}>+{p.minutos} min</Text>
            <Text style={[styles.columnaValor, { color: c.texto }]}>{Math.round(p.totalEstimado)}</Text>
            <View style={styles.filaIcono}>
              <Icono nombre={p.tendencia} color={colorNivel(c, p.nivel)} tamano={14} />
              <Text style={[styles.columnaNivel, { color: c.textoSuave }]}>{textoNivel(p.nivel)}</Text>
            </View>
            <Text style={[styles.columnaHora, { color: c.textoTenue }]}>{p.hora}</Text>
          </View>
        ))}
      </View>
      <Text style={[styles.nota, { color: c.textoTenue }]}>{prediccion.metodo}</Text>
    </Tarjeta>
  );
}

function FlujoPorHora({ resumen }: { resumen: ResumenEstadisticasDto }) {
  const c = useCruceTheme();
  const horas = resumen.flujoPorHora;
  const maximo = Math.max(1, ...horas.map((h) => h.promedio));
  const horaActual = new Date().getHours();
  const [elegida, setElegida] = useState<FlujoHoraDto | null>(null);
  const detalle = elegida ?? horas[horaActual];

  return (
    <Tarjeta etiqueta="Flujo vehicular" titulo="Promedio por hora del día">
      <View style={styles.grafica} accessibilityLabel={`Gráfica de vehículos promedio por hora. Horas pico: ${resumen.horasPico.map(textoHora).join(', ')}`}>
        {horas.map((h) => {
          const esActual = h.hora === horaActual;
          const esElegida = detalle?.hora === h.hora;
          return (
            <Pressable
              key={h.hora}
              style={styles.columnaGrafica}
              onPress={() => setElegida(h)}
              accessibilityRole="button"
              accessibilityLabel={`${textoHora(h.hora)}: ${Math.round(h.promedio)} vehículos`}>
              <View
                style={[
                  styles.barra,
                  {
                    height: `${Math.max(2, (h.promedio / maximo) * 100)}%`,
                    backgroundColor: colorNivel(c, h.nivel),
                    opacity: esElegida ? 1 : esActual ? 0.95 : 0.7,
                    borderWidth: esElegida ? 2 : 0,
                    borderColor: c.texto,
                  },
                ]}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={styles.ejeX}>
        {[0, 6, 12, 18, 23].map((h) => (
          <Text key={h} style={[styles.ejeTexto, { color: c.textoTenue }]}>
            {h === horaActual ? 'ahora' : `${h}h`}
          </Text>
        ))}
      </View>

      {detalle ? (
        <Text style={[styles.suave, { color: c.textoSuave }]}>
          <Text style={{ fontWeight: '800', color: c.texto }}>{textoHora(detalle.hora)}</Text>
          {detalle.muestras > 0
            ? ` · ${Math.round(detalle.promedio)} vehículos en promedio (máx. ${detalle.maximo})`
            : ' · sin datos'}
          {elegida ? '' : ' · toca una barra para ver otra hora'}
        </Text>
      ) : null}

      <View style={styles.datosClave}>
        <DatoClave
          icono="alerta"
          titulo="Horas pico"
          valor={resumen.horasPico.length ? resumen.horasPico.map(textoHora).join(' · ') : '—'}
          color={c.peligroTexto}
        />
        <DatoClave
          icono="listo"
          titulo="Mejor hora para pasar"
          valor={resumen.mejorHora ? `${textoHora(resumen.mejorHora.hora)} (~${Math.round(resumen.mejorHora.promedio)})` : '—'}
          color={c.acentoTexto}
        />
        <DatoClave
          icono="reloj"
          titulo="En las próximas 6 horas"
          valor={
            resumen.mejorHoraProxima
              ? `${textoHora(resumen.mejorHoraProxima.hora)}, en ${resumen.mejorHoraProxima.enHoras} h (~${Math.round(resumen.mejorHoraProxima.promedio)})`
              : '—'
          }
          color={c.texto}
        />
      </View>
    </Tarjeta>
  );
}

function DatoClave({ icono, titulo, valor, color }: { icono: 'alerta' | 'listo' | 'reloj'; titulo: string; valor: string; color: string }) {
  const c = useCruceTheme();
  return (
    <View style={[styles.datoClave, { backgroundColor: c.superficieAlterna }]}>
      <Icono nombre={icono} color={color} tamano={16} />
      <View style={styles.flex}>
        <Text style={[styles.datoTitulo, { color: c.textoTenue }]}>{titulo}</Text>
        <Text style={[styles.datoValor, { color: c.texto }]}>{valor}</Text>
      </View>
    </View>
  );
}

function FlujoPorDia({ resumen }: { resumen: ResumenEstadisticasDto }) {
  const c = useCruceTheme();
  // lunes primero
  const dias = [...resumen.flujoPorDia.slice(1), resumen.flujoPorDia[0]];
  const maximo = Math.max(1, ...dias.map((d) => d.promedio));
  const hoy = new Date().getDay();

  return (
    <Tarjeta etiqueta="Flujo vehicular" titulo="Por día de la semana">
      <View style={styles.lista}>
        {dias.map((d) => (
          <View key={d.dia} style={styles.filaBarra}>
            <Text style={[styles.nombreBarra, { color: c.texto, fontWeight: d.dia === hoy ? '800' : '600' }]}>
              {d.nombre.charAt(0).toUpperCase() + d.nombre.slice(1, 3)}
            </Text>
            <View style={[styles.pista, { backgroundColor: c.superficieAlterna }]}>
              <View style={[styles.relleno, { width: `${(d.promedio / maximo) * 100}%`, backgroundColor: c.acento }]} />
            </View>
            <Text style={[styles.valorBarra, { color: c.textoSuave }]}>{d.muestras ? Math.round(d.promedio) : '—'}</Text>
          </View>
        ))}
      </View>
    </Tarjeta>
  );
}

function Comparativo({ comparativo: k }: { comparativo: ComparativoDto }) {
  const c = useCruceTheme();
  const maximo = Math.max(0.1, k.esperaFijoSegundos, k.esperaAdaptativoSegundos);
  const mejora = k.mejoraPorcentaje;
  const tono: TonoChip = mejora > 1 ? 'exito' : mejora < -1 ? 'peligro' : 'neutro';
  const textoMejora = mejora > 1 ? `${mejora.toFixed(1)} % menos espera` : mejora < -1 ? `${Math.abs(mejora).toFixed(1)} % más espera` : 'Sin diferencia';

  return (
    <Tarjeta
      etiqueta="Desempeño del algoritmo"
      titulo="Fijo vs. adaptativo"
      accesorio={k.muestras > 0 ? <Chip texto={textoMejora} tono={tono} punto /> : undefined}>
      <Text style={[styles.suave, { color: c.textoSuave }]}>
        Espera promedio por vehículo con los mismos conteos, si el semáforo usara el temporizador fijo o el verde
        adaptativo.
      </Text>

      <View style={styles.lista}>
        <BarraEspera etiqueta="Temporizador fijo" segundos={k.esperaFijoSegundos} maximo={maximo} color={c.textoTenue} />
        <BarraEspera etiqueta="Adaptativo" segundos={k.esperaAdaptativoSegundos} maximo={maximo} color={c.acento} />
      </View>

      <View style={[styles.tabla, { borderColor: c.borde }]}>
        <View style={[styles.filaTabla, { backgroundColor: c.superficieAlterna }]}>
          <Text style={[styles.celdaNombre, styles.celdaEncabezado, { color: c.textoTenue }]}>Acceso</Text>
          <Text style={[styles.celda, styles.celdaEncabezado, { color: c.textoTenue }]}>Fijo</Text>
          <Text style={[styles.celda, styles.celdaEncabezado, { color: c.textoTenue }]}>Adapt.</Text>
        </View>
        {[...k.porAcceso, ...(k.ahora.fijoSegundos > 0 || k.ahora.adaptativoSegundos > 0 ? [k.ahora] : [])].map((a) => {
          const gana = a.adaptativoSegundos < a.fijoSegundos;
          return (
            <View key={a.numero} style={[styles.filaTabla, { borderTopColor: c.borde }]}>
              <Text style={[styles.celdaNombre, { color: c.texto, fontWeight: a.numero === 0 ? '800' : '600' }]}>
                {a.numero === 0 ? 'Con el conteo de ahora' : a.nombre}
              </Text>
              <Text style={[styles.celda, { color: c.textoSuave }]}>{a.fijoSegundos.toFixed(1)} s</Text>
              <Text style={[styles.celda, { color: gana ? c.acentoTexto : c.textoSuave, fontWeight: gana ? '800' : '600' }]}>
                {a.adaptativoSegundos.toFixed(1)} s
              </Text>
            </View>
          );
        })}
      </View>

      <Text style={[styles.nota, { color: c.textoTenue }]}>
        Ciclo promedio: {k.cicloFijoSegundos.toFixed(1)} s fijo · {k.cicloAdaptativoSegundos.toFixed(1)} s adaptativo.{' '}
        {k.vehiculosAnalizados.toLocaleString('es-MX')} vehículos analizados. Tiempos de la maqueta; modelo: retraso
        uniforme de Webster más un ciclo extra para los que no alcanzan a pasar.
      </Text>
    </Tarjeta>
  );
}

function BarraEspera({ etiqueta, segundos, maximo, color }: { etiqueta: string; segundos: number; maximo: number; color: string }) {
  const c = useCruceTheme();
  return (
    <View style={styles.grupoEspera}>
      <View style={styles.filaEntre}>
        <Text style={[styles.etiquetaEspera, { color: c.texto }]}>{etiqueta}</Text>
        <Text style={[styles.valorEspera, { color: c.texto }]}>{segundos.toFixed(1)} s</Text>
      </View>
      <View style={[styles.pistaEspera, { backgroundColor: c.superficieAlterna }]}>
        <View style={[styles.relleno, { width: `${(segundos / maximo) * 100}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  centrado: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 24,
  },
  suave: {
    fontSize: 14,
    lineHeight: 20,
  },
  parrafo: {
    fontSize: 14,
    lineHeight: 21,
  },
  codigo: {
    fontFamily: 'Menlo',
    fontSize: 13,
    padding: 12,
    borderRadius: Radio.chico,
  },
  textoError: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
  },
  pie: {
    fontSize: 12,
    textAlign: 'center',
  },
  nota: {
    fontSize: 12,
    lineHeight: 17,
  },
  filaIcono: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filaGrande: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  numeroGrande: {
    fontSize: 44,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  lista: {
    gap: 10,
  },
  filaBarra: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  nombreBarra: {
    width: 52,
    fontSize: 13,
    fontWeight: '600',
  },
  pista: {
    flex: 1,
    height: 10,
    borderRadius: Radio.pildora,
    overflow: 'hidden',
  },
  pistaEspera: {
    alignSelf: 'stretch',
    height: 14,
    borderRadius: Radio.pildora,
    overflow: 'hidden',
  },
  relleno: {
    height: '100%',
    borderRadius: Radio.pildora,
  },
  valorBarra: {
    width: 30,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  aviso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: Radio.medio,
  },
  avisoTexto: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
  },
  columnas: {
    flexDirection: 'row',
    gap: 8,
  },
  columna: {
    flex: 1,
    borderRadius: Radio.medio,
    padding: 12,
    gap: 4,
    alignItems: 'flex-start',
  },
  columnaEtiqueta: {
    fontSize: 12,
    fontWeight: '700',
  },
  columnaValor: {
    fontSize: 26,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  columnaNivel: {
    fontSize: 13,
    fontWeight: '600',
  },
  columnaHora: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  grafica: {
    height: 140,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
  },
  columnaGrafica: {
    flex: 1,
    height: '100%',
    justifyContent: 'flex-end',
  },
  barra: {
    width: '100%',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  ejeX: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: -6,
  },
  ejeTexto: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  datosClave: {
    gap: 8,
  },
  datoClave: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: Radio.medio,
  },
  datoTitulo: {
    fontSize: 12,
    fontWeight: '700',
  },
  datoValor: {
    fontSize: 15,
    fontWeight: '700',
  },
  grupoEspera: {
    gap: 6,
  },
  filaEntre: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  etiquetaEspera: {
    fontSize: 14,
    fontWeight: '600',
  },
  valorEspera: {
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  tabla: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radio.medio,
    overflow: 'hidden',
  },
  filaTabla: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
  },
  celdaNombre: {
    flex: 1,
    fontSize: 13,
  },
  celda: {
    width: 64,
    textAlign: 'right',
    fontSize: 13,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  celdaEncabezado: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
});
