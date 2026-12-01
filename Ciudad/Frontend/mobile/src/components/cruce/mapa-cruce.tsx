import { StyleSheet, Text, View, type DimensionValue } from 'react-native';

import { Semaforo } from '@/components/cruce/semaforo';
import { Radio } from '@/constants/cruce-theme';
import { useCruceTheme } from '@/hooks/use-cruce-theme';
import type { AccesoEstadoDto, ColorLuz } from '@/types/cruce';
import { ACCESOS } from '@/utils/cruce';

interface Props {
  accesos: AccesoEstadoDto[];
  /** Acceso con el turno (1-4) o 0. */
  accesoEnTurno: number;
  parpadeando: boolean;
  etiquetaCentro: string;
}

const pct = (n: number): DimensionValue => `${n}%`;

// Calles: la vertical (Av. Central, Norte-Sur) y la horizontal (Calle 8, Este-Oeste)
const CALLE_INICIO = 33;
const CALLE_ANCHO = 34;
const CALLE_FIN = CALLE_INICIO + CALLE_ANCHO;

// maximo de autos dibujados por acceso; si hay mas se muestra "+N"
const MAX_AUTOS = 3;

/**
 * Cruce visto desde arriba. Cada acceso muestra su semaforo (color real que
 * reporta el backend) y sus autos en fila segun el conteo de la camara.
 * Sentido de circulacion por la derecha:
 *   Norte → baja por el carril izquierdo de la vertical
 *   Sur   → sube por el carril derecho
 *   Este  → va hacia la izquierda por el carril superior
 *   Oeste → va hacia la derecha por el carril inferior
 */
export function MapaCruce({ accesos, accesoEnTurno, parpadeando, etiquetaCentro }: Props) {
  const c = useCruceTheme();
  const porNumero = (n: number) => accesos.find((a) => a.numero === n);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Mapa del cruce. ${accesos
        .map((a) => `${a.nombre}: ${a.color ?? 'apagado'}, ${a.vehiculos} vehículos`)
        .join('. ')}.`}
      style={[styles.mapa, { backgroundColor: c.banqueta }]}>
      {/* calles */}
      <View style={[styles.abs, { left: pct(CALLE_INICIO), width: pct(CALLE_ANCHO), top: 0, bottom: 0, backgroundColor: c.asfalto }]} />
      <View style={[styles.abs, { top: pct(CALLE_INICIO), height: pct(CALLE_ANCHO), left: 0, right: 0, backgroundColor: c.asfalto }]} />

      {/* linea central amarilla (fuera de la interseccion) */}
      <View style={[styles.abs, { left: '49.6%', width: '0.8%', top: 0, height: pct(CALLE_INICIO - 8), backgroundColor: c.lineaCarril }]} />
      <View style={[styles.abs, { left: '49.6%', width: '0.8%', bottom: 0, height: pct(100 - CALLE_FIN - 8), backgroundColor: c.lineaCarril }]} />
      <View style={[styles.abs, { top: '49.6%', height: '0.8%', left: 0, width: pct(CALLE_INICIO - 8), backgroundColor: c.lineaCarril }]} />
      <View style={[styles.abs, { top: '49.6%', height: '0.8%', right: 0, width: pct(100 - CALLE_FIN - 8), backgroundColor: c.lineaCarril }]} />

      {/* pasos peatonales */}
      <Cebra color={c.cebra} vertical={false} style={{ left: pct(CALLE_INICIO + 1), width: pct(CALLE_ANCHO - 2), top: pct(CALLE_INICIO - 7), height: pct(5) }} />
      <Cebra color={c.cebra} vertical={false} style={{ left: pct(CALLE_INICIO + 1), width: pct(CALLE_ANCHO - 2), top: pct(CALLE_FIN + 2), height: pct(5) }} />
      <Cebra color={c.cebra} vertical style={{ top: pct(CALLE_INICIO + 1), height: pct(CALLE_ANCHO - 2), left: pct(CALLE_INICIO - 7), width: pct(5) }} />
      <Cebra color={c.cebra} vertical style={{ top: pct(CALLE_INICIO + 1), height: pct(CALLE_ANCHO - 2), left: pct(CALLE_FIN + 2), width: pct(5) }} />

      {/* autos en fila por acceso */}
      <FilaAutos cantidad={porNumero(1)?.vehiculos ?? 0} color={c.cebra} acceso={1} />
      <FilaAutos cantidad={porNumero(2)?.vehiculos ?? 0} color={c.cebra} acceso={2} />
      <FilaAutos cantidad={porNumero(3)?.vehiculos ?? 0} color={c.cebra} acceso={3} />
      <FilaAutos cantidad={porNumero(4)?.vehiculos ?? 0} color={c.cebra} acceso={4} />

      {/* semaforos en la esquina de llegada de cada acceso.
          En la maqueta el semaforo del Norte da la senal al Sur y el del Sur
          al Norte, asi que en el mapa se dibujan cruzados: la esquina Norte
          muestra la luz del acceso 2 y la esquina Sur la del acceso 1. */}
      <SemaforoEsquina numero={1} fuente={2} color={porNumero(2)?.color ?? null} enTurno={accesoEnTurno === 2} parpadeando={parpadeando} style={{ left: '17%', bottom: '5%' }} />
      <SemaforoEsquina numero={3} fuente={3} color={porNumero(3)?.color ?? null} enTurno={accesoEnTurno === 3} parpadeando={parpadeando} style={{ left: '17%', top: '5%' }} />
      <SemaforoEsquina numero={2} fuente={1} color={porNumero(1)?.color ?? null} enTurno={accesoEnTurno === 1} parpadeando={parpadeando} style={{ right: '17%', bottom: '5%' }} />
      <SemaforoEsquina numero={4} fuente={4} color={porNumero(4)?.color ?? null} enTurno={accesoEnTurno === 4} parpadeando={parpadeando} style={{ right: '17%', top: '5%' }} />

      {/* fase al centro */}
      <View style={styles.centro} pointerEvents="none">
        <View style={[styles.etiquetaCentro, { backgroundColor: c.marca }]}>
          <View style={[styles.puntoCentro, { backgroundColor: c.acento }]} />
          <Text numberOfLines={1} style={[styles.textoCentro, { color: c.marcaTexto }]}>
            {etiquetaCentro}
          </Text>
        </View>
      </View>
    </View>
  );
}

function SemaforoEsquina({
  numero,
  fuente,
  color,
  enTurno,
  parpadeando,
  style,
}: {
  /** Acceso (calle) al que se le dibuja el semaforo: define la letra. */
  numero: number;
  /** Acceso cuyo semaforo fisico da la luz que se muestra (para el aviso de accesibilidad). */
  fuente: number;
  color: ColorLuz | null;
  enTurno: boolean;
  parpadeando: boolean;
  style: object;
}) {
  const c = useCruceTheme();
  const acceso = ACCESOS.find((a) => a.numero === numero);
  const origen = ACCESOS.find((a) => a.numero === fuente);
  return (
    <View style={[styles.abs, styles.esquina, style]}>
      <Semaforo
        color={color}
        tamano={12}
        parpadeando={enTurno && parpadeando}
        accessibilityLabel={`Semáforo ${origen?.nombre} (cruza hacia ${acceso?.nombre}): ${color ?? 'apagado'}`}
      />
      <View style={[styles.letra, { backgroundColor: enTurno ? c.acento : c.superficie, borderColor: c.borde }]}>
        <Text style={[styles.textoLetra, { color: enTurno ? c.marca : c.texto }]}>{origen?.letra}</Text>
      </View>
    </View>
  );
}

function FilaAutos({ cantidad, color, acceso }: { cantidad: number; color: string; acceso: 1 | 2 | 3 | 4 }) {
  const c = useCruceTheme();
  // si no caben todos, el ultimo lugar de la fila lo ocupa el chip "+N"
  const visibles = cantidad > MAX_AUTOS ? MAX_AUTOS - 1 : cantidad;
  const extra = cantidad - visibles;
  const vertical = acceso === 1 || acceso === 2;
  const paso = 7;

  // posicion del auto i, del mas cercano a la interseccion hacia afuera
  const posicion = (i: number) => {
    switch (acceso) {
      case 1: // Norte: carril izquierdo, de arriba hacia el centro
        return { left: pct(38.5), top: pct(CALLE_INICIO - 15 - i * paso) };
      case 2: // Sur: carril derecho, de abajo hacia el centro
        return { left: pct(55.5), top: pct(CALLE_FIN + 9 + i * paso) };
      case 3: // Este: carril superior, de la derecha hacia el centro
        return { top: pct(38.5), left: pct(CALLE_FIN + 9 + i * paso) };
      default: // Oeste: carril inferior, de la izquierda hacia el centro
        return { top: pct(55.5), left: pct(CALLE_INICIO - 15 - i * paso) };
    }
  };

  return (
    <>
      {Array.from({ length: visibles }, (_, i) => (
        <View
          key={i}
          style={[
            styles.abs,
            styles.auto,
            { backgroundColor: color, width: pct(vertical ? 6 : 6.5), height: pct(vertical ? 6.5 : 6) },
            posicion(i),
          ]}
        />
      ))}
      {extra > 0 ? (
        <View
          style={[
            styles.abs,
            styles.extra,
            { backgroundColor: c.marca, marginLeft: vertical ? -6 : 0, marginTop: vertical ? 0 : -3 },
            posicion(visibles),
          ]}>
          <Text style={[styles.textoExtra, { color: c.marcaTexto }]}>+{extra}</Text>
        </View>
      ) : null}
    </>
  );
}

function Cebra({ color, vertical, style }: { color: string; vertical: boolean; style: object }) {
  return (
    <View style={[styles.abs, { flexDirection: vertical ? 'column' : 'row', justifyContent: 'space-between' }, style]}>
      {Array.from({ length: 7 }, (_, i) => (
        <View
          key={i}
          style={{
            backgroundColor: color,
            opacity: 0.9,
            width: vertical ? '100%' : '8%',
            height: vertical ? '8%' : '100%',
            borderRadius: 1,
          }}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  mapa: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: Radio.medio,
    overflow: 'hidden',
  },
  abs: {
    position: 'absolute',
  },
  esquina: {
    alignItems: 'center',
    gap: 4,
  },
  letra: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textoLetra: {
    fontSize: 11,
    fontWeight: '800',
  },
  auto: {
    borderRadius: 3,
  },
  extra: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  textoExtra: {
    fontSize: 10,
    fontWeight: '800',
  },
  centro: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  etiquetaCentro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radio.chico,
    maxWidth: '31%',
  },
  puntoCentro: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  textoCentro: {
    fontSize: 11,
    fontWeight: '700',
  },
});
