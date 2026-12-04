import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { borrarTokenFacial, leerTokenFacial } from '@/api/client';
import { analizarToken, tokenVencido } from '@/api/token';

export type EstadoTokenFacial = 'comprobando' | 'vigente' | 'ausente' | 'vencido';

interface RevisionToken {
  estado: Exclude<EstadoTokenFacial, 'comprobando'>;
  expiraEn: number | null;
}

async function revisarToken(): Promise<RevisionToken> {
  const token = await leerTokenFacial().catch(() => null);
  if (!token) return { estado: 'ausente', expiraEn: null };

  const datos = analizarToken(token);
  if (datos.tipo !== 'facial') return { estado: 'ausente', expiraEn: null };
  if (tokenVencido(token)) {
    await borrarTokenFacial().catch(() => undefined);
    return { estado: 'vencido', expiraEn: null };
  }

  return { estado: 'vigente', expiraEn: datos.expiraEn };
}

/**
 * Vigila el JWT facial guardado. Solo interpreta el token para la interfaz;
 * la validación criptográfica y de permisos siempre la hace el backend.
 */
export function useTokenFacial() {
  const [estado, setEstado] = useState<EstadoTokenFacial>('comprobando');
  const [expiraEn, setExpiraEn] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const revalidar = useCallback(() => setVersion((actual) => actual + 1), []);

  useFocusEffect(useCallback(() => {
    revalidar();
  }, [revalidar]));

  useEffect(() => {
    let cancelado = false;
    let temporizador: ReturnType<typeof setTimeout> | undefined;

    void (async () => {
      const revision = await revisarToken();
      if (cancelado) return;

      setEstado(revision.estado);
      setExpiraEn(revision.expiraEn);

      if (revision.estado === 'vigente' && revision.expiraEn !== null) {
        const restante = revision.expiraEn - Date.now();
        if (restante > 0) {
          temporizador = setTimeout(() => {
            if (cancelado) return;
            setEstado('vencido');
            setExpiraEn(null);
          }, restante);
        }
      }
    })();

    return () => {
      cancelado = true;
      if (temporizador) clearTimeout(temporizador);
    };
  }, [version]);

  const verificar = useCallback(async () => {
    const revision = await revisarToken();
    setEstado(revision.estado);
    setExpiraEn(revision.expiraEn);
    return revision.estado === 'vigente';
  }, []);

  return { estado, expiraEn, verificar, revalidar };
}
