export type TipoToken = 'normal' | 'facial';

export interface DatosToken {
  tipo: TipoToken;
  faceVerified: boolean;
  expiraEn: number | null;
}

export const MENSAJE_TOKEN_FACIAL_VENCIDO =
  'Tu validación facial venció. Vuelve a validar el rostro para continuar.';
export const MENSAJE_TOKEN_VENCIDO = 'Tu sesión venció. Vuelve a iniciar sesión.';

function decodificarBase64Url(valor: string): string {
  const base64 = valor.replace(/-/g, '+').replace(/_/g, '/');
  const relleno = base64.length % 4;
  const normalizado = relleno ? base64 + '='.repeat(4 - relleno) : base64;
  const alfabeto = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  let salida = '';
  let buffer = 0;
  let bits = 0;

  for (const caracter of normalizado) {
    if (caracter === '=') break;
    const indice = alfabeto.indexOf(caracter);
    if (indice < 0) continue;

    buffer = (buffer << 6) | indice;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      salida += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }

  return salida;
}

/** Lee el JWT sin verificar la firma; solo para decisiones de UI. */
export function analizarToken(token: string): DatosToken {
  const partes = token.split('.');
  if (partes.length !== 3) {
    return { tipo: 'normal', faceVerified: false, expiraEn: null };
  }

  try {
    const payload = JSON.parse(decodificarBase64Url(partes[1])) as Record<string, unknown>;
    const faceVerified = payload.face_verified === true || payload.face_verified === 'true';
    const exp = typeof payload.exp === 'number' ? payload.exp : null;

    return {
      tipo: faceVerified ? 'facial' : 'normal',
      faceVerified,
      expiraEn: exp === null ? null : exp * 1000,
    };
  } catch {
    return { tipo: 'normal', faceVerified: false, expiraEn: null };
  }
}

export function tokenVencido(token: string, ahora: number = Date.now()): boolean {
  const { expiraEn } = analizarToken(token);
  return expiraEn !== null && expiraEn <= ahora;
}
