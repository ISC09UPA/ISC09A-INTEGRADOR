
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { ORIENTACIONES, useBordesSeguros } from '@/hooks/useAcomodo';
import { useTema } from '@/hooks/useTema';

interface Props {
  visible: boolean;
  titulo: string;
  descripcion: string;
  textoConfirmar: string;
  textoCancelar?: string;
  peligroso?: boolean;
  onCancelar: () => void;
  onConfirmar: () => void;
}

export function Confirmar({
  visible,
  titulo,
  descripcion,
  textoConfirmar,
  textoCancelar = 'Cancelar',
  peligroso = false,
  onCancelar,
  onConfirmar,
}: Props) {
  const tema = useTema();
  const bordes = useBordesSeguros();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancelar}
      supportedOrientations={ORIENTACIONES}
    >
      <View className="flex-1 bg-black/50" style={bordes}>
        {/* Con scroll: en horizontal un texto largo no cabe en la altura */}
        <ScrollView contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <View
            className="w-full rounded-2xl p-4"
            style={{
              maxWidth: 340,
              backgroundColor: tema.surfaceContainerLowest,
            }}
          >
            <Text style={{ fontSize: 18, fontWeight: '600', color: tema.onSurface }}>
              {titulo}
            </Text>

            <Text style={{ marginTop: 6, fontSize: 14, color: tema.onSurfaceVariant }}>
              {descripcion}
            </Text>

            <View className="mt-4 flex-row gap-2">
              <Pressable
                onPress={onCancelar}
                accessibilityRole="button"
                className="min-h-12 flex-1 items-center justify-center rounded-xl py-3"
                style={{ backgroundColor: tema.surfaceContainer }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: tema.onSurface }}>
                  {textoCancelar}
                </Text>
              </Pressable>

              <Pressable
                onPress={onConfirmar}
                accessibilityRole="button"
                className="min-h-12 flex-1 items-center justify-center rounded-xl py-3"
                style={{ backgroundColor: peligroso ? tema.error : tema.primary }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: peligroso ? tema.onError : tema.onPrimary }}>
                  {textoConfirmar}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}
