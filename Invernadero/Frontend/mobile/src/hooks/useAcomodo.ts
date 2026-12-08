import { useWindowDimensions } from 'react-native';
import { useSafeAreaInsets, type EdgeInsets } from 'react-native-safe-area-context';

/** Para <Modal supportedOrientations>: en iOS un modal sin esto no gira con la app. */
export const ORIENTACIONES: ('portrait' | 'landscape' | 'landscape-left' | 'landscape-right')[] = [
  'portrait',
  'landscape',
  'landscape-left',
  'landscape-right',
];

/** Ancho máximo del contenido: en horizontal y en tablet queda centrado en vez de estirarse de lado a lado. */
export const ANCHO_MAX_CONTENIDO = 1040;

/** Formularios (login, registro, contraseña…): más angostos para que se lean bien. */
export const ANCHO_MAX_FORMULARIO = 480;

/** Ancho mínimo de una tarjeta: con menos no caben dos columnas. */
export const ANCHO_MIN_COLUMNA = 320;

/** Separación entre tarjetas y margen de la pantalla. */
export const SEPARACION = 12;
export const MARGEN = 16;

/**
 * Espacio al final del scroll en las pestañas: el botón del micrófono sobresale de la barra y tapaba la última
 * tarjeta.
 */
export const ESPACIO_FINAL_PESTANAS = 112;

export interface Acomodo {
  ancho: number;
  alto: number;
  horizontal: boolean;
  /** 2 si caben dos tarjetas de ANCHO_MIN_COLUMNA lado a lado. */
  columnas: 1 | 2;
  /** Margen a cada lado: el normal más la zona segura (notch a los lados en horizontal). */
  margenIzquierdo: number;
  margenDerecho: number;
}

const SIN_INSETS: EdgeInsets = { top: 0, bottom: 0, left: 0, right: 0 };

export function calcularAcomodo(ancho: number, alto: number, insets: EdgeInsets = SIN_INSETS): Acomodo {
  const margenIzquierdo = MARGEN + insets.left;
  const margenDerecho = MARGEN + insets.right;
  const util = Math.min(ancho - margenIzquierdo - margenDerecho, ANCHO_MAX_CONTENIDO);
  return {
    ancho,
    alto,
    horizontal: ancho > alto,
    columnas: util >= 2 * ANCHO_MIN_COLUMNA + SEPARACION ? 2 : 1,
    margenIzquierdo,
    margenDerecho,
  };
}

/**
 * Con useWindowDimensions (no Dimensions.get): se recalcula al girar el teléfono.
 * conNotch = false cuando la pantalla ya dejó el notch afuera con useBordesSeguros (pantallas fuera de las pestañas).
 */
export function useAcomodo(conNotch = true): Acomodo {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  if (conNotch) return calcularAcomodo(width, height, insets);
  return calcularAcomodo(width - insets.left - insets.right, height, SIN_INSETS);
}

/**
 * Para la vista de afuera de una pantalla sin la barra de pestañas: deja libre la barra de estado arriba y el notch
 * a los lados (en horizontal). El contenido de adentro usa useAcomodo(false).
 */
export function useBordesSeguros() {
  const insets = useSafeAreaInsets();
  return { paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right };
}

/**
 * contentContainerStyle de un ScrollView/FlatList: centrado, con ancho máximo y respetando el notch a los lados.
 * arriba/abajo son el relleno vertical (abajo: ESPACIO_FINAL_PESTANAS en las pestañas).
 */
export function estiloContenido(
  acomodo: Acomodo,
  { arriba = MARGEN, abajo = MARGEN, anchoMax = ANCHO_MAX_CONTENIDO, separacion = SEPARACION } = {},
) {
  return {
    width: '100%' as const,
    maxWidth: anchoMax + acomodo.margenIzquierdo + acomodo.margenDerecho,
    alignSelf: 'center' as const,
    paddingTop: arriba,
    paddingBottom: abajo,
    paddingLeft: acomodo.margenIzquierdo,
    paddingRight: acomodo.margenDerecho,
    gap: separacion,
  };
}

/** Solo centra con ancho máximo (para pantallas cuyo contenido ya trae sus márgenes, p. ej. px-gutter-mobile). */
export function estiloCentrado(anchoMax: number = ANCHO_MAX_CONTENIDO) {
  return { width: '100%' as const, maxWidth: anchoMax, alignSelf: 'center' as const };
}

/**
 * Foto con su proporción (ancho / alto; 4:3 el área de captura de Identificar, 16:9 la webcam de la Raspberry): todo
 * el ancho disponible, pero sin pasar del 45 % del alto de la pantalla (en horizontal el alto es poco; así cabe
 * también lo de abajo sin desplazarse).
 */
export function tamanoCaptura(
  anchoDisponible: number,
  altoPantalla: number,
  proporcion: number = 4 / 3,
): { ancho: number; alto: number } {
  // Hacia abajo: redondear hacia arriba podía pasarse 1 px del ancho y cortar el borde
  const alto = Math.floor(Math.min(anchoDisponible / proporcion, altoPantalla * 0.45));
  return { ancho: Math.floor(alto * proporcion), alto };
}
