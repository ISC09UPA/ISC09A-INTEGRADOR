import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';

import { api } from '@/api';
import PetSwitcher from '@/components/pet-switcher';
import { colors } from '@/config';
import { useApp } from '@/context/app-context';
import type { Feeding, FeedingSource } from '@/types';
import { formatDateTime } from '@/utils';

const FILTERS: { label: string; value: FeedingSource | undefined }[] = [
  { label: 'Todas', value: undefined },
  { label: 'Automáticas', value: 'auto' },
  { label: 'Manuales', value: 'manual' },
];
const PAGE = 20;

// Pestaña "Historial": comidas servidas, con filtro y paginación
export default function HistoryScreen() {
  const { activePet } = useApp();
  const [filter, setFilter] = useState<FeedingSource | undefined>(undefined);
  const [items, setItems] = useState<Feeding[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const petId = activePet?.id;

  const fetchPage = useCallback(
    async (reset: boolean) => {
      if (!petId || busy.current) return;
      busy.current = true;
      setLoading(true);
      try {
        setError('');
        const offset = reset ? 0 : items.length;
        const rows = await api.feedings(petId, { source: filter, offset, limit: PAGE });
        setItems((prev) => (reset ? rows : [...prev, ...rows]));
        setDone(rows.length < PAGE);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        busy.current = false;
        setLoading(false);
        setRefreshing(false);
      }
    },
    [petId, filter, items.length]
  );

  useFocusEffect(
    useCallback(() => {
      setItems([]);
      setDone(false);
      busy.current = false;
      fetchPage(true);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [petId, filter])
  );

  if (!activePet) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 24 }}>
        <Text style={{ textAlign: 'center', color: colors.muted }}>Registra una mascota para ver su historial.</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, padding: 16 }}>
      <PetSwitcher />
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        {FILTERS.map((f) => {
          const sel = filter === f.value;
          return (
            <Pressable
              key={f.label}
              onPress={() => setFilter(f.value)}
              style={{
                paddingVertical: 7,
                paddingHorizontal: 14,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: sel ? colors.primary : colors.border,
                backgroundColor: sel ? colors.primary : '#fff',
              }}>
              <Text style={{ color: sel ? '#fff' : colors.text, fontWeight: '600' }}>{f.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {error ? <Text style={{ color: colors.danger, marginBottom: 8 }}>{error}</Text> : null}
      <FlatList
        data={items}
        keyExtractor={(i) => String(i.id)}
        refreshing={refreshing}
        onRefresh={() => {
          setRefreshing(true);
          busy.current = false;
          fetchPage(true);
        }}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (!done && !loading) fetchPage(false);
        }}
        ListEmptyComponent={
          !loading ? (
            <Text style={{ textAlign: 'center', color: colors.muted, marginTop: 40 }}>Aún no hay registros.</Text>
          ) : null
        }
        ListFooterComponent={loading ? <ActivityIndicator color={colors.primary} style={{ margin: 16 }} /> : null}
        renderItem={({ item }) => (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: '#fff',
              borderRadius: 14,
              padding: 14,
              marginBottom: 10,
              borderWidth: 1,
              borderColor: colors.border,
            }}>
            <Text style={{ fontSize: 24, marginRight: 12 }}>{item.source === 'auto' ? '🤖' : '✋'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '700', color: colors.text, fontSize: 16 }}>{item.amount_g} g</Text>
              <Text style={{ color: colors.muted, fontSize: 12 }}>{formatDateTime(item.created_at)}</Text>
            </View>
            <Text
              style={{
                color: item.source === 'auto' ? colors.auto : colors.primaryDark,
                fontWeight: '700',
                fontSize: 12,
              }}>
              {item.source === 'auto' ? 'Automática' : 'Manual'}
            </Text>
          </View>
        )}
      />
    </View>
  );
}
