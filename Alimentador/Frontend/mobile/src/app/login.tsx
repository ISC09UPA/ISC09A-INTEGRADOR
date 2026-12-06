import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';

import { Button, ErrorText, Field } from '@/components/ui';
import { colors } from '@/config';
import { useApp } from '@/context/app-context';

export default function LoginScreen() {
  const { login } = useApp();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async () => {
    setError('');
    if (!email.trim() || !password) return setError('Escribe tu correo y contraseña');
    setLoading(true);
    try {
      await login(email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 90 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 48, textAlign: 'center' }}>🐾</Text>
        <Text style={{ fontSize: 28, fontWeight: '800', textAlign: 'center', color: colors.text }}>
          Alimentador Inteligente
        </Text>
        <Text style={{ textAlign: 'center', color: colors.muted, marginBottom: 32, marginTop: 4 }}>
          Inicia sesión para cuidar a tu mascota
        </Text>
        <ErrorText>{error}</ErrorText>
        <Field
          label="Correo"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="correo@ejemplo.com"
        />
        <Field label="Contraseña" value={password} onChangeText={setPassword} secureTextEntry placeholder="••••••" />
        <Button title="Iniciar sesión" onPress={submit} loading={loading} />
        <View style={{ height: 12 }} />
        <Button title="Crear cuenta" variant="ghost" onPress={() => router.push('/register')} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
