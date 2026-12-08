import { describe, expect, it } from '@jest/globals';
import { primerErrorDeValidacion } from '../services/backendApi';

describe('errores de validación de la API', () => {
  it('toma el primer mensaje de "errors"', () => {
    expect(
      primerErrorDeValidacion({
        title: 'One or more validation errors occurred.',
        errors: { Password: ['Esa contraseña es de las más usadas y se adivina fácil. Elige otra.'] },
      }),
    ).toBe('Esa contraseña es de las más usadas y se adivina fácil. Elige otra.');
  });

  it('sin "errors" no inventa nada', () => {
    expect(primerErrorDeValidacion({ detail: 'x' })).toBeUndefined();
    expect(primerErrorDeValidacion(undefined)).toBeUndefined();
  });
});
