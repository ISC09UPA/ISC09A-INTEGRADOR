import { describe, expect, it } from '@jest/globals';
import { BackendApiError } from '../services/backendApi';
import { hayMas, nombreResultado, tonoResultado } from '../services/bitacoraService';
import { construirEstadoDispositivo } from '../services/telemetriaMapping';
import { MENSAJE_PARO, puedeAjustar, puedeControlar } from '../utils/permisos';
import { resultadoDeRechazo } from '../src/voz/envio';

describe('matriz de permisos', () => {
  it('umbral y modo automático: solo admin', () => {
    expect(puedeAjustar('admin')).toBe(true);
    expect(puedeAjustar('operador')).toBe(false);
    expect(puedeAjustar('visitante')).toBe(false);
    expect(puedeAjustar(undefined)).toBe(false);
  });

  it('el operador sigue pudiendo regar y hacer paro', () => {
    expect(puedeControlar('operador')).toBe(true);
  });

  it('el mensaje del paro es el mismo que manda la API', () => {
    expect(MENSAJE_PARO).toBe('Detenido por paro de emergencia; un administrador debe reanudar');
  });
});

describe('estado del paro de emergencia', () => {
  it('lo toma de la Raspberry', () => {
    expect(construirEstadoDispositivo({ paroEmergencia: true }, undefined, Date.now()).paroEmergencia).toBe(true);
    expect(construirEstadoDispositivo({ paroEmergencia: false }, undefined, Date.now()).paroEmergencia).toBe(false);
  });

  it('si la Raspberry no contestó, es desconocido (null), nunca "sin paro"', () => {
    expect(construirEstadoDispositivo(null, undefined, Date.now()).paroEmergencia).toBeNull();
  });
});

describe('voz rechazada por la API', () => {
  it.each([
    [403, 'sin_permiso', 'No tienes permiso: solo un administrador puede activar o reanudar el riego automático.'],
    [409, 'paro_emergencia', MENSAJE_PARO],
    [429, 'limite_riegos', 'Ya se hicieron 6 riegos manuales en la última hora (el máximo).'],
  ])('%p %p se muestra como orden entendida pero no ejecutada', (status, codigo, mensaje) => {
    const error = new BackendApiError(mensaje, status, { codigo, texto: 'activa el modo automático', accion: 'modo_auto' });

    expect(resultadoDeRechazo(error)).toEqual({
      texto: 'activa el modo automático',
      accion: 'modo_auto',
      entendido: true,
      ejecutado: false,
      mensaje,
    });
  });

  it('otros errores siguen siendo errores de envío', () => {
    expect(resultadoDeRechazo(new BackendApiError('Caído', 503, { title: 'x' }))).toBeNull();
    expect(resultadoDeRechazo(new BackendApiError('Sin sesión', 401))).toBeNull();
    expect(resultadoDeRechazo(new Error('red'))).toBeNull();
  });
});

describe('bitácora', () => {
  it('paginación', () => {
    expect(hayMas({ pagina: 1, tamano: 30, total: 31, elementos: [] })).toBe(true);
    expect(hayMas({ pagina: 2, tamano: 30, total: 60, elementos: [] })).toBe(false);
  });

  it('resultados legibles y con tono', () => {
    expect(nombreResultado('sin_permiso')).toBe('Sin permiso');
    expect(tonoResultado('ok')).toBe('ok');
    expect(tonoResultado('limite')).toBe('error');
    expect(tonoResultado('no_disponible')).toBe('aviso');
  });
});
