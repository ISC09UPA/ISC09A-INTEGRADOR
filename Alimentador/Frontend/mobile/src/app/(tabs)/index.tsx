import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, RefreshControl, ScrollView, Text, View } from 'react-native';

import { api } from '@/api';
import PetSwitcher from '@/components/pet-switcher';
import { Button, Card, Field } from '@/components/ui';
import { colors } from '@/config';
import { useApp } from '@/context/app-context';
import type { PetStats } from '@/types';
import { ageText, formatDateTime, shortDay } from '@/utils';

function Stat({ label, value, color }: { label: string; value: string | number; color?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={{ fontSize: 22, fontWeight: '800', color: color || colors.text }}>{value}</Text>
      <Text style={{ fontSize: 12, color: colors.muted }}>{label}</Text>
    </View>
  );
}

// Pestaña "Inicio": progreso del día, servir ahora, gráfica de 7 días y resumen
export default function HomeScreen() {
  const { activePet, user } = useApp();
  const [stats, setStats] = useState<PetStats | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [amount, setAmount] = useState('');
  const [feeding, setFeeding] = useState(false);
  const [error, setError] = useState('');
  const petId = activePet?.id;

  const load = useCallback(async () => {
    if (!petId) return;
    try {
      setError('');
      setStats(await api.stats(petId));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [petId]);

  useFocusEffect(
    useCallback(() => {
      setStats(null);
      load();
    }, [load])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  if (!activePet) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, padding: 24, justifyContent: 'center' }}>
        <Text style={{ fontSize: 48, textAlign: 'center' }}>🐕</Text>
        <Text style={{ fontSize: 20, fontWeight: '800', textAlign: 'center', color: colors.text }}>
          Hola, {user?.name}
        </Text>
        <Text style={{ textAlign: 'center', color: colors.muted, marginVertical: 12 }}>
          Aún no has registrado ninguna mascota.
        </Text>
        <Button title="Registrar mascota" onPress={() => router.navigate('/mascota')} />
      </View>
    );
  }

  const feedNow = async () => {
    const g = Number(amount || activePet.portion_g);
    if (!g || g <= 0) return Alert.alert('Cantidad inválida', 'Escribe los gramos a servir.');
    setFeeding(true);
    try {
      await api.feed(activePet.id, g);
      setAmount('');
      await load();
    } catch (e) {
      Alert.alert('Error', (e as Error).message);
    } finally {
      setFeeding(false);
    }
  };

  const goal = activePet.daily_goal_g;
  const todayTotal = stats?.today.total ?? 0;
  const pct = Math.min(todayTotal / goal, 1);
  const max = Math.max(...(stats?.last7.map((d) => d.total) || [0]), goal, 1);
  const age = ageText(activePet.birth_date);

  return (
    <ScrollView
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      keyboardShouldPersistTaps="handled">
      <PetSwitcher />

      <Card>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>{activePet.name}</Text>
        <Text style={{ color: colors.muted, marginTop: 2 }}>
          {[activePet.species, activePet.breed, age, activePet.weight_kg ? `${activePet.weight_kg} kg` : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {activePet.food_type ? (
          <Text style={{ marginTop: 8, color: colors.text }}>🍖 {activePet.food_type}</Text>
        ) : null}
        {activePet.habitat ? <Text style={{ marginTop: 4, color: colors.text }}>🏡 {activePet.habitat}</Text> : null}
      </Card>

      {error ? <Text style={{ color: colors.danger, marginBottom: 10 }}>{error}</Text> : null}

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>Hoy</Text>
        <Text style={{ fontSize: 28, fontWeight: '800', color: colors.primaryDark }}>
          {todayTotal} g <Text style={{ fontSize: 16, color: colors.muted, fontWeight: '600' }}>/ {goal} g</Text>
        </Text>
        <View style={{ height: 12, backgroundColor: '#F3E8DC', borderRadius: 6, marginTop: 10, overflow: 'hidden' }}>
          <View
            style={{
              width: `${pct * 100}%`,
              height: '100%',
              backgroundColor: pct >= 1 ? colors.success : colors.primary,
            }}
          />
        </View>
        <Text style={{ color: colors.muted, marginTop: 6, fontSize: 12 }}>
          {pct >= 1 ? 'Meta diaria cumplida ✅' : `Faltan ${goal - todayTotal} g para la meta`} ·{' '}
          {stats?.today.count ?? 0} servidas
        </Text>
      </Card>

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 10 }}>Alimentar manualmente</Text>
        <Field
          value={amount}
          onChangeText={setAmount}
          keyboardType="number-pad"
          placeholder={`Gramos (por defecto ${activePet.portion_g})`}
          style={{ marginBottom: 0 }}
        />
        <Button title="Servir ahora" onPress={feedNow} loading={feeding} style={{ marginTop: 12 }} />
      </Card>

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 12 }}>Últimos 7 días</Text>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 120 }}>
          {(stats?.last7 || []).map((d) => (
            <View key={d.day} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <Text style={{ fontSize: 10, color: colors.muted }}>{d.total || ''}</Text>
              <View
                style={{
                  width: 22,
                  height: Math.max((d.total / max) * 90, d.total ? 4 : 2),
                  backgroundColor: d.total >= goal ? colors.success : colors.primary,
                  borderRadius: 4,
                  opacity: d.total ? 1 : 0.25,
                }}
              />
              <Text style={{ fontSize: 11, color: colors.muted, marginTop: 4 }}>{shortDay(d.day)}</Text>
            </View>
          ))}
        </View>
        <Text style={{ fontSize: 11, color: colors.muted, marginTop: 8 }}>Verde = meta diaria alcanzada</Text>
      </Card>

      <Card>
        <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 12 }}>Resumen general</Text>
        <View style={{ flexDirection: 'row', marginBottom: 14 }}>
          <Stat label="Promedio por día" value={`${stats?.overall.avg_per_day ?? 0} g`} />
          <Stat label="Total servido" value={`${((stats?.overall.total_g ?? 0) / 1000).toFixed(2)} kg`} />
        </View>
        <View style={{ flexDirection: 'row', marginBottom: 14 }}>
          <Stat label="Automáticas" value={stats?.overall.auto ?? 0} color={colors.auto} />
          <Stat label="Manuales" value={stats?.overall.manual ?? 0} color={colors.primaryDark} />
        </View>
        <Text style={{ fontSize: 12, color: colors.muted }}>
          Última comida: {formatDateTime(stats?.overall.last_feeding)}
        </Text>
      </Card>
    </ScrollView>
  );
}
