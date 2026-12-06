import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { api } from '@/api';
import { Text, View } from 'react-native';

import { colors } from '@/config';
import { capitalize, resultLabel } from '@/labels';
import type { Feeding } from '@/types';
import { formatDateTime } from '@/utils';

// Un ciclo del alimentador: resultado, modo, especie identificada, gramos y foto de la cámara
export default function FeedingRow({ item }: { item: Feeding }) {
  const [loaded, setLoaded] = useState<{ path: string; uri: string } | null>(null);
  const photo = loaded?.path === item.imagen_url ? loaded.uri : null;
  useEffect(() => {
    let active = true;
    if (item.imagen_url?.startsWith('/api/detections/')) {
      const path = item.imagen_url;
      api.privateImage(path).then(result => { if (active) setLoaded({ path, uri: result.data_uri }); }).catch(() => {});
    }
    return () => { active = false; };
  }, [item.imagen_url]);
  const served = item.evento === 'DISPENSADO';
  const auto = item.source === 'auto';
  const detail = [
    item.especie ? capitalize(item.especie) : null,
    item.confianza != null ? `${Math.round(item.confianza * 100)} %` : null,
    item.nivel_deposito ? `depósito ${item.nivel_deposito.toLowerCase()}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#fff',
        borderRadius: 14,
        padding: 12,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: colors.border,
        opacity: served ? 1 : 0.85,
      }}>
      {photo ? (
        <Image
          source={{ uri: photo }}
          style={{ width: 48, height: 48, borderRadius: 10, marginRight: 12, backgroundColor: '#F3E8DC' }}
          contentFit="cover"
        />
      ) : (
        <Text style={{ fontSize: 24, width: 48, textAlign: 'center', marginRight: 12 }}>
          {served ? (auto ? '🤖' : '✋') : '⚠️'}
        </Text>
      )}
      <View style={{ flex: 1 }}>
        <Text style={{ fontWeight: '700', color: served ? colors.text : colors.danger, fontSize: 15 }}>
          {served ? (item.amount_g != null ? `${item.amount_g} g servidos` : 'Comida servida') : resultLabel(item)}
        </Text>
        {detail ? <Text style={{ color: colors.muted, fontSize: 12 }}>{detail}</Text> : null}
        <Text style={{ color: colors.muted, fontSize: 12 }}>{formatDateTime(item.created_at)}</Text>
      </View>
      <Text style={{ color: auto ? colors.auto : colors.primaryDark, fontWeight: '700', fontSize: 12 }}>
        {auto ? 'Automática' : 'Manual'}
      </Text>
    </View>
  );
}
