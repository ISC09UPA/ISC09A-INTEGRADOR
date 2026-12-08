import { Children, type ReactNode } from 'react';
import { View } from 'react-native';
import { SEPARACION, useAcomodo } from '@/hooks/useAcomodo';

/**
 * Tarjetas en una columna (celular en vertical) o en dos si el ancho alcanza (horizontal, tablet). En dos columnas
 * se reparten alternadas (1ª izquierda, 2ª derecha…) para que las alturas queden parejas y el orden de lectura se
 * conserve de arriba abajo.
 */
export function Columnas({ children, separacion = SEPARACION }: { children: ReactNode; separacion?: number }) {
  const { columnas } = useAcomodo();
  const tarjetas = Children.toArray(children);

  if (columnas === 1) return <View style={{ gap: separacion }}>{tarjetas}</View>;

  const izquierda = tarjetas.filter((_, i) => i % 2 === 0);
  const derecha = tarjetas.filter((_, i) => i % 2 === 1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: separacion }} testID="dos-columnas">
      <View style={{ flex: 1, minWidth: 0, gap: separacion }}>{izquierda}</View>
      <View style={{ flex: 1, minWidth: 0, gap: separacion }}>{derecha}</View>
    </View>
  );
}
