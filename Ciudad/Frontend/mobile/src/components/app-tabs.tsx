import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useColorScheme } from 'react-native';

import { Colors } from '@/constants/theme';
import { useSesion } from '@/hooks/use-sesion';

/**
 * Sin sesion (usuario normal): Cruce, Trafico y Acceso (login del personal).
 * Con sesion (administrador u operador): Cruce, Control, Estadisticas,
 * Emergencias y Cuenta. Cambiar `hidden` reinicia la barra, por eso solo
 * cambia al iniciar o cerrar sesion.
 */
export default function AppTabs() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'unspecified' ? 'light' : scheme];
  const { esCiudadano } = useSesion();

  return (
    <NativeTabs
      backgroundColor={colors.background}
      indicatorColor={colors.backgroundElement}
      labelStyle={{ selected: { color: colors.text } }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Cruce</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="road.lanes" md="traffic" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="trafico" hidden={!esCiudadano}>
        <NativeTabs.Trigger.Label>Tráfico</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="car.fill" md="directions_car" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="control" hidden={esCiudadano}>
        <NativeTabs.Trigger.Label>Control</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="slider.horizontal.3" md="tune" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="estadisticas" hidden={esCiudadano}>
        <NativeTabs.Trigger.Label>Estadísticas</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="chart.bar.fill" md="bar_chart" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="emergencias" hidden={esCiudadano}>
        <NativeTabs.Trigger.Label>Emergencias</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="cross.case.fill" md="emergency" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="cuenta">
        <NativeTabs.Trigger.Label>{esCiudadano ? 'Acceso' : 'Cuenta'}</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="person.crop.circle" md="account_circle" />
      </NativeTabs.Trigger>

      {/* pantalla de ejemplo de Expo: fuera de la barra */}
      <NativeTabs.Trigger name="explore" hidden />
    </NativeTabs>
  );
}
