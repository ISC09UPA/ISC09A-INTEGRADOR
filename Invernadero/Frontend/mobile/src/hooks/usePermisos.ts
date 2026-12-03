import { useSesion } from '../../store/useSesionStore';
import { esAdmin, puedeAjustar, puedeControlar } from '../../utils/permisos';

/** Permisos del usuario de la sesión (ver utils/permisos.ts). */
export function usePermisos() {
  const rol = useSesion((s) => s.usuario?.rol);
  return {
    rol,
    puedeControlar: puedeControlar(rol),
    puedeAjustar: puedeAjustar(rol),
    esAdmin: esAdmin(rol),
  };
}
