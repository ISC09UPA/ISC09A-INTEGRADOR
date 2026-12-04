import { useWindowDimensions } from 'react-native';

export function useDiseno() {
  const { width, height } = useWindowDimensions();
  const estrecho = width < 360;
  const bajo = height < 680;
  const margen = width < 360 ? 12 : width < 700 ? 20 : 32;

  return {
    width,
    height,
    estrecho,
    bajo,
    margen,
    anchoContenido: Math.min(width - margen * 2, 520),
    espacio: bajo ? 16 : height > 900 ? 26 : 22,
    espacioAmplio: bajo ? 18 : height > 900 ? 30 : 24,
    padding: estrecho ? 14 : width < 700 ? 18 : 24,
    campoAltura: bajo ? 46 : 52,
    botonAltura: bajo ? 48 : 52,
    titulo: estrecho ? 24 : width >= 700 ? 32 : 28,
    texto: estrecho ? 13 : 14,
    icono: estrecho ? 16 : 18,
  };
}
