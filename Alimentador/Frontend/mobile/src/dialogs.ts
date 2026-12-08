import { Alert, Platform } from 'react-native';

// En la versión web (react-native-web) Alert.alert no muestra nada: se usan los diálogos del navegador.

export function avisar(titulo: string, mensaje?: string) {
  if (Platform.OS === 'web') {
    window.alert(mensaje ? `${titulo}\n\n${mensaje}` : titulo);
  } else {
    Alert.alert(titulo, mensaje);
  }
}

export function confirmar(titulo: string, mensaje: string, textoAceptar: string, alAceptar: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(`${titulo}\n\n${mensaje}`)) alAceptar();
    return;
  }
  Alert.alert(titulo, mensaje, [
    { text: 'Cancelar', style: 'cancel' },
    { text: textoAceptar, style: 'destructive', onPress: alAceptar },
  ]);
}
