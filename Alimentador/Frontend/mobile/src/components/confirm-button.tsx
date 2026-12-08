import { useState } from 'react';
import { Text, View } from 'react-native';

import { Button, ErrorText } from '@/components/ui';
import { colors } from '@/config';

type Props = {
  title: string;
  message: string;
  actionLabel: string;
  onConfirm: () => Promise<void>;
};

// La confirmación se dibuja en la app; no depende de avisos del navegador o del sistema.
export default function ConfirmButton({ title, message, actionLabel, onConfirm }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm();
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo completar la operación. Intenta otra vez.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 16 }}>
      {open ? (
        <View style={{ padding: 16, borderWidth: 1, borderColor: colors.danger, borderRadius: 12, backgroundColor: colors.card }}>
          <Text style={{ fontWeight: '700', color: colors.text, marginBottom: 8 }}>{title}</Text>
          <Text style={{ color: colors.text, marginBottom: 12 }}>{message}</Text>
          <ErrorText>{error}</ErrorText>
          <Button title={actionLabel} variant="danger" loading={busy} onPress={confirm} />
          {!busy ? <Button title="Cancelar" variant="ghost" style={{ marginTop: 10 }} onPress={() => setOpen(false)} /> : null}
        </View>
      ) : (
        <Button title={title} variant="danger" onPress={() => { setError(''); setOpen(true); }} />
      )}
    </View>
  );
}
