import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { api } from '@/api';
import { Button, Card, ErrorText } from '@/components/ui';
import { colors } from '@/config';
import type { Recognition } from '@/types';
import { formatDateTime } from '@/utils';

export default function RecognitionScreen() {
  const [records, setRecords] = useState<Recognition[]>([]);
  const [selected, setSelected] = useState<Recognition | null>(null);
  const [photo, setPhoto] = useState('');
  const [map, setMap] = useState<{ data_uri: string; label: string } | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const action = useCallback(async (work: () => Promise<void>) => {
    setBusy(true); setError(''); setMessage('');
    try { await work(); }
    catch (e) { setError(e instanceof Error ? e.message : 'No se pudo completar la consulta'); }
    finally { setBusy(false); }
  }, []);
  const refresh = useCallback(async () => {
    const rows = await api.detections();
    setRecords(rows); setSelected(rows[0] ?? null); setPhoto('');
  }, []);
  useEffect(() => {
    let active = true;
    api.detections().then(rows => {
      if (active) { setRecords(rows); setSelected(rows[0] ?? null); }
    }).catch(e => { if (active) setError(e instanceof Error ? e.message : 'No se pudo consultar el historial'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  return (
    <ScrollView style={{ backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16 }}>
      <Card>
        <Text style={{ fontSize: 20, fontWeight: '700', marginBottom: 8 }}>Reconocimiento de mascotas</Text>
        <Text style={{ marginBottom: 12 }}>Muestra la imagen del celular frente a la cámara de la Raspberry. El sensor inicia la captura; también puedes pedir una muestra desde aquí.</Text>
        <Button title="Identificar con cámara" loading={busy} onPress={() => void action(async () => {
          const result = await api.recognize(); setMessage(result.message);
        })} />
        <Text style={{ color: colors.muted, marginVertical: 10 }}>Esta muestra solo identifica: no sirve comida. Cuando termine, actualiza los resultados.</Text>
        <Button title="Actualizar resultados" variant="ghost" loading={busy} onPress={() => void action(refresh)} />
      </Card>
      <ErrorText>{error}</ErrorText>
      {message ? <Text accessibilityLiveRegion="polite" style={{ marginBottom: 12 }}>{message}</Text> : null}
      {selected ? (
        <Card>
          <Text style={{ fontWeight: '700', fontSize: 18 }}>{selected.pet?.replace(/_/g, ' ') ?? 'No se detecta ninguna mascota confirmada'}</Text>
          <Text>{(selected.confidence * 100).toFixed(1)} % · {selected.matches}/{selected.total_images} coincidencias</Text>
          <Text style={{ color: colors.muted, marginBottom: 12 }}>{formatDateTime(selected.created_at)}</Text>
          <Button title="Ver foto" loading={busy} variant="ghost" onPress={() => void action(async () => {
            const result = await api.privateImage(`/api/detections/${selected.id}/images/0`); setPhoto(result.data_uri);
          })} />
          {photo ? <Image source={{ uri: photo }} contentFit="contain" style={{ width: '100%', height: 220, marginVertical: 12 }} /> : null}
          <Button title="Enviar reporte por correo" loading={busy} onPress={() => void action(async () => {
            const result = await api.emailDetection(selected.id); setMessage(result.message);
          })} />
        </Card>
      ) : <Text style={{ marginBottom: 16 }}>Todavía no hay identificaciones en esta cuenta.</Text>}
      <Card>
        <Button title="Ver ubicación" loading={busy} variant="ghost" onPress={() => void action(async () => { setMap(await api.map()); })} />
        {map ? <View><Text style={{ marginTop: 10 }}>{map.label}</Text><Image source={{ uri: map.data_uri }} style={{ width: '100%', height: 210 }} contentFit="contain" /></View> : null}
      </Card>
      {records.map(record => (
        <Pressable key={record.id} onPress={() => { setSelected(record); setPhoto(''); }} accessibilityRole="button">
          <Card><Text style={{ fontWeight: '700' }}>{record.pet?.replace(/_/g, ' ') ?? 'Sin confirmar'}</Text><Text>{formatDateTime(record.created_at)}</Text></Card>
        </Pressable>
      ))}
    </ScrollView>
  );
}
