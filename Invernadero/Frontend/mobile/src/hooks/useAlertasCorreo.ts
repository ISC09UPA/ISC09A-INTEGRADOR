import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { backendApiEnabled } from '../../services/backendApi';
import { cambiarRecibirAlertas, obtenerRecibirAlertas } from '../../services/usuariosService';

const CLAVE = ['yo', 'recibirAlertas'] as const;

/** Preferencia "Recibir alertas por correo" del usuario de la sesión. */
export function useRecibirAlertas() {
  return useQuery({
    queryKey: CLAVE,
    queryFn: obtenerRecibirAlertas,
    enabled: backendApiEnabled,
    staleTime: 5 * 60_000,
  });
}

/** Cambia la preferencia; el switch se mueve al instante y regresa si la API falla. */
export function useCambiarRecibirAlertas() {
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: cambiarRecibirAlertas,
    onMutate: async (nuevo: boolean) => {
      await cliente.cancelQueries({ queryKey: CLAVE });
      const anterior = cliente.getQueryData<boolean>(CLAVE);
      cliente.setQueryData(CLAVE, nuevo);
      return { anterior };
    },
    onError: (_e, _nuevo, contexto) => {
      if (contexto?.anterior !== undefined) cliente.setQueryData(CLAVE, contexto.anterior);
    },
    onSuccess: (valor) => cliente.setQueryData(CLAVE, valor),
  });
}
