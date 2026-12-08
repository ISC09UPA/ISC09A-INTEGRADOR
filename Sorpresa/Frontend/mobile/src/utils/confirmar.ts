import { Alert, Platform } from 'react-native';

/**
 * Pide confirmación antes de una acción importante (abrir el locker, cancelar, cerrar sesión).
 * En web usa window.confirm; en el celular, un diálogo nativo.
 */
export function confirmar(titulo: string, mensaje: string, aceptar = 'Continuar'): Promise<boolean> {
  if (Platform.OS === 'web') {
    return Promise.resolve(typeof window === 'undefined' ? true : window.confirm(`${titulo}\n\n${mensaje}`));
  }
  return new Promise((ok) => {
    Alert.alert(titulo, mensaje, [
      { text: 'Cancelar', style: 'cancel', onPress: () => ok(false) },
      { text: aceptar, onPress: () => ok(true) },
    ], { cancelable: true, onDismiss: () => ok(false) });
  });
}
