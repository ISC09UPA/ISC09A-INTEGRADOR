import { Tabs, TabList, TabTrigger, TabSlot, TabTriggerSlotProps, TabListProps } from 'expo-router/ui';
import { Pressable, View, StyleSheet } from 'react-native';

import { ThemedText } from './themed-text';
import { ThemedView } from './themed-view';

import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useSesion } from '@/hooks/use-sesion';

/** Mismas pestanas que en el celular (ver app-tabs.tsx): una distinta para usuario normal y para personal. */
export default function AppTabs() {
  const { esCiudadano } = useSesion();

  return (
    <Tabs>
      <TabSlot style={{ height: '100%' }} />
      <TabList asChild>
        <CustomTabList>
          <TabTrigger name="index" href="/" asChild>
            <TabButton>Cruce</TabButton>
          </TabTrigger>
          <TabTrigger name="trafico" href="/trafico" asChild>
            <TabButton visible={esCiudadano}>Tráfico</TabButton>
          </TabTrigger>
          <TabTrigger name="control" href="/control" asChild>
            <TabButton visible={!esCiudadano}>Control</TabButton>
          </TabTrigger>
          <TabTrigger name="estadisticas" href="/estadisticas" asChild>
            <TabButton visible={!esCiudadano}>Estadísticas</TabButton>
          </TabTrigger>
          <TabTrigger name="emergencias" href="/emergencias" asChild>
            <TabButton visible={!esCiudadano}>Emergencias</TabButton>
          </TabTrigger>
          <TabTrigger name="cuenta" href="/cuenta" asChild>
            <TabButton>{esCiudadano ? 'Acceso' : 'Cuenta'}</TabButton>
          </TabTrigger>
          {/* pantalla de ejemplo de Expo: registrada pero sin boton */}
          <TabTrigger name="explore" href="/explore" asChild>
            <TabButton visible={false}>Explore</TabButton>
          </TabTrigger>
        </CustomTabList>
      </TabList>
    </Tabs>
  );
}

export function TabButton({
  children,
  isFocused,
  visible = true,
  ...props
}: TabTriggerSlotProps & { visible?: boolean }) {
  if (!visible) return null;
  return (
    <Pressable {...props} style={({ pressed }) => pressed && styles.pressed}>
      <ThemedView type={isFocused ? 'backgroundSelected' : 'backgroundElement'} style={styles.tabButtonView}>
        <ThemedText type="small" themeColor={isFocused ? 'text' : 'textSecondary'}>
          {children}
        </ThemedText>
      </ThemedView>
    </Pressable>
  );
}

export function CustomTabList(props: TabListProps) {
  return (
    <View {...props} style={styles.tabListContainer}>
      <ThemedView type="backgroundElement" style={styles.innerContainer}>
        <ThemedText type="smallBold" style={styles.brandText}>
          VíaClara
        </ThemedText>
        {props.children}
      </ThemedView>
    </View>
  );
}

const styles = StyleSheet.create({
  tabListContainer: {
    position: 'absolute',
    width: '100%',
    padding: Spacing.three,
    justifyContent: 'center',
    alignItems: 'center',
    flexDirection: 'row',
  },
  innerContainer: {
    paddingVertical: Spacing.two,
    paddingHorizontal: Spacing.five,
    borderRadius: Spacing.five,
    flexDirection: 'row',
    alignItems: 'center',
    flexGrow: 1,
    gap: Spacing.two,
    maxWidth: MaxContentWidth,
  },
  brandText: {
    marginRight: 'auto',
  },
  pressed: {
    opacity: 0.7,
  },
  tabButtonView: {
    paddingVertical: Spacing.one,
    paddingHorizontal: Spacing.three,
    borderRadius: Spacing.three,
  },
});
