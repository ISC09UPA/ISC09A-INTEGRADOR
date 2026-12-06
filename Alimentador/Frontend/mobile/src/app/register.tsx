import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text } from 'react-native';

import { Button, ErrorText, Field } from '@/components/ui';
import { colors } from '@/config';
import { useApp } from '@/context/app-context';

export default function RegisterScreen() {
  const { register } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setError('');
    if (!name.trim() || !email.trim() || !password) return setError('Completa todos los campos');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Correo inválido');
    if (password.length < 6) return setError('La contraseña debe tener al menos 6 caracteres');
    if (password !== confirm) return setError('Las contraseñas no coinciden');
    setLoading(true);
    try {
      await register(name.trim(), email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 24, fontWeight: '800', color: colors.text, marginBottom: 20 }}>Crear cuenta</Text>
        <ErrorText>{error}</ErrorText>
        <Field label="Nombre" value={name} onChangeText={setName} placeholder="Tu nombre" />
        <Field
          label="Correo"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="correo@ejemplo.com"
        />
        <Field
          label="Contraseña"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="Mínimo 6 caracteres"
        />
        <Field label="Confirmar contraseña" value={confirm} onChangeText={setConfirm} secureTextEntry />
        <Button title="Registrarme" onPress={submit} loading={loading} />
        <Button title="Ya tengo cuenta" variant="ghost" style={{ marginTop: 12 }} onPress={() => router.back()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
