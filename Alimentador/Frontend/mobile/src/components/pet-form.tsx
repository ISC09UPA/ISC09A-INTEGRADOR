import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';

import { api } from '@/api';
import { confirmar } from '@/dialogs';
import { Button, Chips, ErrorText, Field } from '@/components/ui';
import { colors } from '@/config';
import { useApp } from '@/context/app-context';
import type { Pet, PetInput, Species } from '@/types';

// 2023-02-30 cumple el formato pero no existe: el backend (DateOnly) lo rechazaría sin mensaje.
function fechaExiste(texto: string) {
  const [a, m, d] = texto.split('-').map(Number);
  const fecha = new Date(Date.UTC(a, m - 1, d));
  return fecha.getUTCFullYear() === a && fecha.getUTCMonth() === m - 1 && fecha.getUTCDate() === d;
}

// Las mismas especies que identifica la cámara de la Raspberry (Custom Vision)
const SPECIES: { label: string; value: Species }[] = [
  { label: '🐶 Perro', value: 'perro' },
  { label: '🐱 Gato', value: 'gato' },
  { label: '🐰 Conejo', value: 'conejo' },
];
const SEX = [
  { label: 'Macho', value: 'macho' },
  { label: 'Hembra', value: 'hembra' },
];

const str = (v: unknown) => (v == null ? '' : String(v));

type Props = {
  pet?: Pet;
  onSaved?: (pet: Pet | null) => void;
  onCancel?: () => void;
};

// Formulario para crear o editar una mascota. Si recibe `pet`, edita.
export default function PetForm({ pet, onSaved, onCancel }: Props) {
  const { loadPets, setActivePetId } = useApp();
  const [f, setF] = useState({
    name: str(pet?.name),
    species: (pet?.species || 'perro') as Species,
    breed: str(pet?.breed),
    sex: pet?.sex || '',
    birth_date: pet?.birth_date ? String(pet.birth_date).slice(0, 10) : '',
    weight_kg: str(pet?.weight_kg),
    food_type: str(pet?.food_type),
    daily_goal_g: str(pet?.daily_goal_g ?? 200),
    habitat: str(pet?.habitat),
    notes: str(pet?.notes),
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (k: Exclude<keyof typeof f, 'species'>) => (v: string) => setF((s) => ({ ...s, [k]: v }));

  const save = async () => {
    setError('');
    if (!f.name.trim()) return setError('El nombre es obligatorio');
    if (f.birth_date && !/^\d{4}-\d{2}-\d{2}$/.test(f.birth_date))
      return setError('La fecha debe ser AAAA-MM-DD (ej. 2022-05-14)');
    if (f.birth_date && !fechaExiste(f.birth_date)) return setError('Esa fecha no existe en el calendario');
    if (f.birth_date && f.birth_date > new Date().toISOString().slice(0, 10))
      return setError('La fecha de nacimiento no puede ser futura');
    const weight = f.weight_kg ? Number(f.weight_kg.replace(',', '.')) : null;
    const goal = Number(f.daily_goal_g);
    if (f.weight_kg && (weight === null || isNaN(weight) || weight <= 0)) return setError('Peso inválido');
    if (!goal || goal <= 0) return setError('La meta diaria debe ser mayor a 0');

    const payload: PetInput = {
      name: f.name.trim(),
      species: f.species,
      breed: f.breed.trim(),
      sex: f.sex,
      birth_date: f.birth_date || null, // la API espera una fecha válida o null
      weight_kg: weight,
      food_type: f.food_type.trim(),
      daily_goal_g: goal,
      habitat: f.habitat.trim(),
      notes: f.notes.trim(),
    };
    setLoading(true);
    try {
      const saved = pet ? await api.updatePet(pet.id, payload) : await api.createPet(payload);
      await loadPets();
      setActivePetId(saved.id);
      onSaved?.(saved);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const remove = () => {
    if (!pet) return;
    confirmar('Eliminar mascota', `¿Seguro que quieres eliminar a ${pet.name} y todo su historial?`, 'Eliminar', async () => {
      try {
        await api.deletePet(pet.id);
        await loadPets();
        onSaved?.(null);
      } catch (e) {
        setError((e as Error).message);
      }
    });
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 22, fontWeight: '800', color: colors.text, marginBottom: 16 }}>
          {pet ? `Editar a ${pet.name}` : 'Registrar mascota'}
        </Text>
        <ErrorText>{error}</ErrorText>
        <Field label="Nombre *" value={f.name} onChangeText={set('name')} placeholder="Ej. Firulais" />
        <Chips
          label="Especie * (la que reconoce la cámara)"
          options={SPECIES}
          value={f.species}
          onChange={(species) => setF((s) => ({ ...s, species }))}
        />
        <Field label="Raza" value={f.breed} onChangeText={set('breed')} placeholder="Ej. Labrador" />
        <Chips label="Sexo" options={SEX} value={f.sex} onChange={set('sex')} />
        <Field
          label="Fecha de nacimiento (AAAA-MM-DD)"
          value={f.birth_date}
          onChangeText={set('birth_date')}
          placeholder="2022-05-14"
          keyboardType="numbers-and-punctuation"
          maxLength={10}
        />
        <Field
          label="Peso (kg)"
          value={f.weight_kg}
          onChangeText={set('weight_kg')}
          keyboardType="decimal-pad"
          placeholder="Ej. 12.5"
        />
        <Field
          label="Tipo de alimentación"
          value={f.food_type}
          onChangeText={set('food_type')}
          placeholder="Ej. Croquetas para adulto, 2 veces al día"
        />
        <Field
          label="Meta diaria de alimento (g)"
          value={f.daily_goal_g}
          onChangeText={set('daily_goal_g')}
          keyboardType="number-pad"
        />
        <Field
          label="Hábitat"
          value={f.habitat}
          onChangeText={set('habitat')}
          multiline
          placeholder="Ej. Vive dentro de casa, patio con sombra, duerme en la sala…"
        />
        <Field
          label="Notas"
          value={f.notes}
          onChangeText={set('notes')}
          multiline
          placeholder="Alergias, cuidados especiales, etc."
        />
        <Button title={pet ? 'Guardar cambios' : 'Guardar mascota'} onPress={save} loading={loading} />
        {onCancel ? <Button title="Cancelar" variant="ghost" style={{ marginTop: 12 }} onPress={onCancel} /> : null}
        {pet ? <Button title="Eliminar mascota" variant="danger" style={{ marginTop: 12 }} onPress={remove} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
