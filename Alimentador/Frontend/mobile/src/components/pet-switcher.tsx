import { Pressable, ScrollView, Text } from 'react-native';

import { colors } from '@/config';
import { useApp } from '@/context/app-context';

// Fila horizontal para cambiar de mascota activa (solo se muestra si hay más de una)
export default function PetSwitcher() {
  const { pets, activePet, setActivePetId } = useApp();
  if (pets.length < 2) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14, flexGrow: 0 }}>
      {pets.map((p) => {
        const sel = activePet?.id === p.id;
        return (
          <Pressable
            key={p.id}
            onPress={() => setActivePetId(p.id)}
            style={{
              paddingVertical: 8,
              paddingHorizontal: 16,
              borderRadius: 20,
              marginRight: 8,
              borderWidth: 1,
              borderColor: sel ? colors.primary : colors.border,
              backgroundColor: sel ? colors.primary : '#fff',
            }}>
            <Text style={{ color: sel ? '#fff' : colors.text, fontWeight: '700' }}>{p.name}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
