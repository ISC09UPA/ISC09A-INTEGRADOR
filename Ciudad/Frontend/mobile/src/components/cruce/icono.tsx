import { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';

type NombreSimbolo = ComponentProps<typeof SymbolView>['name'];

/**
 * Iconos de la app: SF Symbols en iOS y Material Symbols en Android/web
 * (expo-symbols). Un solo lugar para cambiar un icono en toda la app.
 */
const ICONOS = {
  cruce: { ios: 'road.lanes', android: 'traffic', web: 'traffic' },
  emergencia: { ios: 'cross.case.fill', android: 'emergency', web: 'emergency' },
  control: { ios: 'slider.horizontal.3', android: 'tune', web: 'tune' },
  alerta: { ios: 'exclamationmark.triangle.fill', android: 'warning', web: 'warning' },
  sinConexion: { ios: 'wifi.slash', android: 'wifi_off', web: 'wifi_off' },
  flecha: { ios: 'arrow.right', android: 'arrow_forward', web: 'arrow_forward' },
  menos: { ios: 'minus', android: 'remove', web: 'remove' },
  mas: { ios: 'plus', android: 'add', web: 'add' },
  listo: { ios: 'checkmark', android: 'check', web: 'check' },
  detener: { ios: 'stop.circle.fill', android: 'stop_circle', web: 'stop_circle' },
  reloj: { ios: 'clock', android: 'schedule', web: 'schedule' },
  camara: { ios: 'video.fill', android: 'videocam', web: 'videocam' },
  auto: { ios: 'car.fill', android: 'directions_car', web: 'directions_car' },
  medica: { ios: 'staroflife.fill', android: 'medical_services', web: 'medical_services' },
  incendio: { ios: 'flame.fill', android: 'local_fire_department', web: 'local_fire_department' },
  seguridad: { ios: 'shield.fill', android: 'local_police', web: 'local_police' },
  estadisticas: { ios: 'chart.bar.fill', android: 'bar_chart', web: 'bar_chart' },
  usuario: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' },
  usuarios: { ios: 'person.2.fill', android: 'group', web: 'group' },
  salir: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout', web: 'logout' },
  candado: { ios: 'lock.fill', android: 'lock', web: 'lock' },
  sube: { ios: 'arrow.up.right', android: 'trending_up', web: 'trending_up' },
  baja: { ios: 'arrow.down.right', android: 'trending_down', web: 'trending_down' },
  estable: { ios: 'arrow.right', android: 'trending_flat', web: 'trending_flat' },
  borrar: { ios: 'trash', android: 'delete', web: 'delete' },
} satisfies Record<string, NombreSimbolo>;

export type NombreIcono = keyof typeof ICONOS;

export function Icono({ nombre, color, tamano = 20 }: { nombre: NombreIcono; color: string; tamano?: number }) {
  return <SymbolView name={ICONOS[nombre]} tintColor={color} size={tamano} />;
}
