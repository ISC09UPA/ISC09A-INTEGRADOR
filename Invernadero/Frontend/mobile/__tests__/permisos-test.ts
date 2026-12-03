import { describe, expect, it } from '@jest/globals';
import { esAdmin, ETIQUETA_ROL, normalizarRol, puedeControlar, ROLES } from '../utils/permisos';

describe('normalizarRol', () => {
  it.each(['admin', 'operador', 'visitante'] as const)('respeta el rol conocido %p', (rol) => {
    expect(normalizarRol(rol)).toBe(rol);
  });

  it.each([undefined, null, '', 'superusuario', 'ADMIN', 42])('cualquier otro valor (%p) es visitante', (valor) => {
    expect(normalizarRol(valor)).toBe('visitante');
  });
});

describe('puedeControlar', () => {
  it('operador y admin controlan el invernadero', () => {
    expect(puedeControlar('operador')).toBe(true);
    expect(puedeControlar('admin')).toBe(true);
  });

  it('visitante y sin sesión no', () => {
    expect(puedeControlar('visitante')).toBe(false);
    expect(puedeControlar(undefined)).toBe(false);
    expect(puedeControlar(null)).toBe(false);
  });
});

describe('esAdmin', () => {
  it('solo admin gestiona usuarios', () => {
    expect(esAdmin('admin')).toBe(true);
    expect(esAdmin('operador')).toBe(false);
    expect(esAdmin('visitante')).toBe(false);
  });
});

describe('ROLES', () => {
  it('la pantalla de usuarios ofrece los 3 roles con etiqueta', () => {
    expect(ROLES).toEqual(['visitante', 'operador', 'admin']);
    for (const rol of ROLES) expect(ETIQUETA_ROL[rol]).toBeTruthy();
  });
});
