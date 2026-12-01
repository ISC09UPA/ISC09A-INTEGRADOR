import { PaletaCruce, type ColoresCruce } from '@/constants/cruce-theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

/** Colores de VíaClara segun el tema claro/oscuro del telefono. */
export function useCruceTheme(): ColoresCruce {
  const scheme = useColorScheme();
  return scheme === 'dark' ? PaletaCruce.dark : PaletaCruce.light;
}
