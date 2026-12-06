import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';

import PetForm from '@/components/pet-form';
import PetSwitcher from '@/components/pet-switcher';
import { Button, Card } from '@/components/ui';
import { colors } from '@/config';
import { useApp } from '@/context/app-context';

// Pestaña "Mascota": ver/editar la mascota activa, agregar otra y cerrar sesión
export default function PetTab() {
  const { activePet, user, logout } = useApp();
  const [mode, setMode] = useState<null | 'edit' | 'new'>(null);

  const done = () => {
    setMode(null);
    router.navigate('/');
  };

  if (mode === 'new' || !activePet) {
    return <PetForm key="new" onSaved={done} onCancel={activePet ? () => setMode(null) : undefined} />;
  }
  if (mode === 'edit') {
    return <PetForm key={activePet.id} pet={activePet} onSaved={done} onCancel={() => setMode(null)} />;
  }

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }}>
      <PetSwitcher />
      <Card>
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text }}>{activePet.name}</Text>
        {(
          [
            ['Especie', activePet.species],
            ['Raza', activePet.breed],
            ['Sexo', activePet.sex],
            ['Nacimiento', activePet.birth_date && String(activePet.birth_date).slice(0, 10)],
            ['Peso', activePet.weight_kg && `${activePet.weight_kg} kg`],
            ['Alimentación', activePet.food_type],
            ['Meta diaria', `${activePet.daily_goal_g} g`],
            ['Porción', `${activePet.portion_g} g`],
            ['Hábitat', activePet.habitat],
            ['Notas', activePet.notes],
          ] as const
        )
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <View key={k} style={{ marginTop: 10 }}>
              <Text style={{ fontSize: 12, color: colors.muted }}>{k}</Text>
              <Text style={{ fontSize: 16, color: colors.text }}>{v}</Text>
            </View>
          ))}
      </Card>
      <Button title="Editar mascota" onPress={() => setMode('edit')} />
      <Button title="Agregar otra mascota" variant="ghost" style={{ marginTop: 12 }} onPress={() => setMode('new')} />
      <Text style={{ textAlign: 'center', color: colors.muted, marginTop: 28, marginBottom: 10 }}>
        Sesión: {user?.email}
      </Text>
      <Button title="Cerrar sesión" variant="danger" onPress={logout} />
    </ScrollView>
  );
}
