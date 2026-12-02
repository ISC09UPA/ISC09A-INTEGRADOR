import { describe, expect, it } from '@jest/globals';
import { anchoBarra, SIN_DATO, textoConUnidad } from '../utils/valoresSensor';

describe('textoConUnidad', () => {
  it.each([undefined, null, Number.NaN, Number.POSITIVE_INFINITY])('sin dato (%p) muestra "—"', (valor) => {
    expect(textoConUnidad(valor, '%')).toBe(SIN_DATO);
  });

  it('el 0 es un dato real y se muestra', () => {
    expect(textoConUnidad(0, '%')).toBe('0%');
  });

  it('agrega la unidad tal cual (con o sin espacio)', () => {
    expect(textoConUnidad(24.5, ' °C')).toBe('24.5 °C');
    expect(textoConUnidad(45, '%')).toBe('45%');
  });

  it('redondea a los decimales pedidos', () => {
    expect(textoConUnidad(45.237, '%')).toBe('45.2%');
    expect(textoConUnidad(72.6, '%', 0)).toBe('73%');
  });

  it('separa miles al estilo de México', () => {
    expect(textoConUnidad(12400, ' lx', 0)).toBe('12,400 lx');
  });
});

describe('anchoBarra', () => {
  it('sin dato la barra queda vacía', () => {
    expect(anchoBarra(undefined)).toBe('0%');
    expect(anchoBarra(null)).toBe('0%');
    expect(anchoBarra(Number.NaN)).toBe('0%');
  });

  it('respeta valores entre 0 y 100', () => {
    expect(anchoBarra(0)).toBe('0%');
    expect(anchoBarra(37.5)).toBe('37.5%');
    expect(anchoBarra(100)).toBe('100%');
  });

  it('nunca se sale de la tarjeta (sensor mal calibrado)', () => {
    expect(anchoBarra(130)).toBe('100%');
    expect(anchoBarra(-8)).toBe('0%');
  });
});
