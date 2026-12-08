import { Component, type ErrorInfo, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Boton from '@/components/ui/Boton';
import { colors, font } from '@/constants/tokens';

interface Estado { error: Error | null }

/**
 * Evita la pantalla en blanco si un componente falla al dibujarse: muestra un aviso
 * y permite reintentar sin cerrar la app ni perder la sesión.
 */
export default class LimiteErrores extends Component<{ children: ReactNode }, Estado> {
  state: Estado = { error: null };

  static getDerivedStateFromError(error: Error): Estado {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error de interfaz', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={s.contenedor} testID="limite-errores">
        <Text style={s.titulo}>Algo salió mal en esta pantalla</Text>
        <Text style={s.texto}>Tus datos están a salvo. Puedes intentarlo de nuevo.</Text>
        <Boton titulo="Reintentar" icono="refresh-cw" onPress={() => this.setState({ error: null })} />
      </View>
    );
  }
}

const s = StyleSheet.create({
  contenedor: { flex: 1, padding: 24, gap: 12, justifyContent: 'center', backgroundColor: '#F4F7F2' },
  titulo: { fontFamily: font.bold, fontSize: 18, color: colors.texto, textAlign: 'center' },
  texto: { fontFamily: font.regular, fontSize: 14, color: colors.textoSuave, textAlign: 'center' },
});
