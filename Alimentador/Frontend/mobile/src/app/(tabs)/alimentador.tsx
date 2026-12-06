import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Text, View } from 'react-native';

import { api } from '@/api';
import FeedingRow from '@/components/feeding-row';
import { Button, Card, ErrorText, Field } from '@/components/ui';
import { colors } from '@/config';
import { LEVEL_COLORS, LEVEL_LABELS } from '@/labels';
import type { Device, Feeding, LevelChange } from '@/types';
import { formatDateTime } from '@/utils';

// Pestaña "Alimentador": vincular la Raspberry y ver lo que reporta (depósito, plato, avisos y ciclos)
export default function DeviceScreen() {
  const [device, setDevice] = useState<Device | null | undefined>(undefined);
  const [levels, setLevels] = useState<LevelChange[]>([]);
  const [cycles, setCycles] = useState<Feeding[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setError('');
      const { device: d } = await api.device();
      setDevice(d);
      if (d) {
        const [l, c] = await Promise.all([api.deviceLevels(10), api.deviceCycles(10)]);
        setLevels(l);
        setCycles(c);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const link = async () => {
    setError('');
    if (!deviceId.trim()) return setError('Escribe el DEVICE_ID de la Raspberry');
    setSaving(true);
    try {
      setDevice(await api.linkDevice(deviceId.trim()));
      setDeviceId('');
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const unlink = () =>
    Alert.alert('Desvincular alimentador', 'Los ciclos nuevos ya no se anotarán a tus mascotas.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desvincular',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.unlinkDevice();
            setDevice(null);
            setLevels([]);
            setCycles([]);
          } catch (e) {
            setError((e as Error).message);
          }
        },
      },
    ]);

  if (device === undefined && !error) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!device) {
    return (
      <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 20 }}>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, marginBottom: 8 }}>
          Vincula tu alimentador
        </Text>
        <Text style={{ color: colors.muted, marginBottom: 20 }}>
          Escribe el DEVICE_ID que está en el archivo .env de la Raspberry (por defecto alimentador-01).
        </Text>
        <ErrorText>{error}</ErrorText>
        <Field
          label="DEVICE_ID"
          value={deviceId}
          onChangeText={setDeviceId}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="alimentador-01"
        />
        <Button title="Vincular" onPress={link} loading={saving} />
      </ScrollView>
    );
  }

  const nivel = device.nivel_deposito;
  const pct = device.deposito_pct;

  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
      <ErrorText>{error}</ErrorText>

      <Card>
        <Text style={{ fontSize: 20, fontWeight: '800', color: colors.text }}>{device.id}</Text>
        <Text style={{ color: colors.muted, marginTop: 2 }}>
          {device.last_seen_at ? `Último reporte: ${formatDateTime(device.last_seen_at)}` : 'Aún no ha reportado nada'}
        </Text>
      </Card>

      <Card style={nivel && device.alerta ? { borderColor: LEVEL_COLORS[nivel] } : undefined}>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>Depósito</Text>
        <Text style={{ fontSize: 26, fontWeight: '800', color: nivel ? LEVEL_COLORS[nivel] : colors.muted }}>
          {nivel ? LEVEL_LABELS[nivel] : 'Sin lectura'}
          {pct != null ? <Text style={{ fontSize: 16, color: colors.muted }}> · {Math.round(pct)} %</Text> : null}
        </Text>
        {pct != null ? (
          <View style={{ height: 12, backgroundColor: '#F3E8DC', borderRadius: 6, marginTop: 10, overflow: 'hidden' }}>
            <View
              style={{
                width: `${Math.max(0, Math.min(pct, 100))}%`,
                height: '100%',
                backgroundColor: nivel ? LEVEL_COLORS[nivel] : colors.primary,
              }}
            />
          </View>
        ) : null}
        {nivel === 'VACIO' ? (
          <Text style={{ color: colors.danger, marginTop: 8, fontWeight: '600' }}>
            Con el depósito vacío el alimentador no sirve. Rellénalo.
          </Text>
        ) : nivel === 'BAJO' ? (
          <Text style={{ color: colors.primaryDark, marginTop: 8, fontWeight: '600' }}>Queda poco alimento.</Text>
        ) : null}
      </Card>

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 4 }}>Plato</Text>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>
          {device.peso_plato_g != null ? `${Math.round(device.peso_plato_g)} g` : 'Sin lectura'}
        </Text>
        <Text style={{ color: colors.muted, fontSize: 12, marginTop: 2 }}>Peso medido en el último ciclo</Text>
      </Card>

      <Text style={{ fontWeight: '800', color: colors.text, fontSize: 16, marginTop: 6, marginBottom: 10 }}>
        Avisos del depósito
      </Text>
      {levels.length === 0 ? (
        <Text style={{ color: colors.muted, marginBottom: 14 }}>Sin cambios de nivel todavía.</Text>
      ) : (
        levels.map((l) => (
          <View
            key={l.id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: '#fff',
              borderRadius: 12,
              padding: 12,
              marginBottom: 8,
              borderWidth: 1,
              borderColor: l.alerta ? LEVEL_COLORS[l.nivel] : colors.border,
            }}>
            <Text style={{ fontSize: 18, marginRight: 10 }}>{l.alerta ? '⚠️' : '📦'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: LEVEL_COLORS[l.nivel] }}>
                {l.nivel_anterior ? `${LEVEL_LABELS[l.nivel_anterior]} → ` : ''}
                {LEVEL_LABELS[l.nivel]}
                {l.deposito_pct != null ? ` (${Math.round(l.deposito_pct)} %)` : ''}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{formatDateTime(l.created_at)}</Text>
            </View>
          </View>
        ))
      )}

      <Text style={{ fontWeight: '800', color: colors.text, fontSize: 16, marginTop: 6, marginBottom: 10 }}>
        Últimos ciclos
      </Text>
      {cycles.length === 0 ? (
        <Text style={{ color: colors.muted, marginBottom: 14 }}>Sin ciclos todavía.</Text>
      ) : (
        cycles.map((c) => <FeedingRow key={c.id} item={c} />)
      )}

      <Button title="Desvincular alimentador" variant="danger" style={{ marginTop: 16 }} onPress={unlink} />
    </ScrollView>
  );
}
