import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import HeroCard from '@/components/home/HeroCard';
import QuickCard from '@/components/home/QuickCard';
import ListaLockers from '@/components/lockers/ListaLockers';
import Seccion from '@/components/ui/Seccion';
import Vidrio from '@/components/ui/Vidrio';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';
import type { DatosLockers } from '@/hooks/useLockers';

export default function UserHome({ lockers, cargando, error }: DatosLockers) {
  const router = useRouter();
  const d = useDiseno();

  return (
    <View style={{
      flexGrow: 1,
      gap: d.espacioAmplio,
      justifyContent: d.height >= 720 ? ('space-between' as const) : ('flex-start' as const),
    }}>
      <HeroCard
        chip="Sin renta activa"
        titulo={'Guarda lo\nimportante.'}
        texto="Renta un locker seguro en menos de un minuto."
        boton="Rentar un locker"
        tono="menta"
        onPress={() => router.push('/lockers')}
      />

      <Seccion titulo="Accesos rápidos" subtitulo="Lo que más usas, a un toque">
        <View style={[s.fila, { gap: d.bajo ? 12 : 14 }, d.estrecho && s.columna]}>
          <QuickCard
            icono="clock"
            titulo="Mis rentas"
            subtitulo="Consulta y crea rentas"
            tinte={pastel.lavanda}
            onPress={() => router.push('/rentas')}
          />
          <QuickCard
            icono="bell"
            titulo="Mis avisos"
            subtitulo="Sin alertas nuevas"
            tinte={pastel.cielo}
            onPress={() => router.push('/actividad')}
          />
        </View>
      </Seccion>

      <Seccion titulo="Lockers cercanos" subtitulo="Disponibles cerca de ti">
        <ListaLockers lockers={lockers.slice(0, 3)} cargando={cargando} error={error} cuadricula />
      </Seccion>

      <Vidrio tinte={pastel.durazno} style={[s.nota, { padding: d.estrecho ? 12 : 16, gap: d.estrecho ? 8 : 12 }]}>
        <Feather name="star" size={d.icono + 4} color="#B47A4C" />
        <View style={{ flex: 1 }}>
          <Text style={[s.notaTitulo, { fontSize: Math.max(d.texto, 13) }]}>Consejo del día</Text>
          <Text style={[s.notaTexto, { fontSize: Math.max(d.texto - 1, 12) }]}>Revisa el estado de la puerta antes de cerrar tu renta.</Text>
        </View>
      </Vidrio>
    </View>
  );
}

const s = StyleSheet.create({
  fila: { flexDirection: 'row', gap: 12 },
  columna: { flexDirection: 'column' },
  nota: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16 },
  notaTitulo: { fontFamily: font.bold, fontSize: 14, color: colors.texto },
  notaTexto: { fontFamily: font.regular, fontSize: 13, color: colors.textoSuave, marginTop: 3 },
});
