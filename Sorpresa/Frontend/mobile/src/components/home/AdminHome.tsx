import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import HeroCard from '@/components/home/HeroCard';
import StatCard from '@/components/home/StatCard';
import ListaLockers from '@/components/lockers/ListaLockers';
import Seccion from '@/components/ui/Seccion';
import Vidrio from '@/components/ui/Vidrio';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';
import type { DatosLockers } from '@/hooks/useLockers';

export default function AdminHome({ lockers, cargando, error }: DatosLockers) {
  const router = useRouter();
  const d = useDiseno();
  const disponibles = lockers.filter((l) => l.estado === 'Disponible').length;
  const ocupados = lockers.filter((l) => l.estado === 'Ocupado').length;
  const mantenimiento = lockers.filter((l) => l.estado === 'Mantenimiento').length;
  const total = Math.max(lockers.length, 1);
  const porcentajeLibre = Math.round((disponibles / total) * 100);

  return (
    <View style={{
      flexGrow: 1,
      gap: d.espacioAmplio,
      justifyContent: d.height >= 720 ? ('space-between' as const) : ('flex-start' as const),
    }}>
      <HeroCard
        chip="Panel en vivo"
        titulo={'Todo bajo\ncontrol.'}
        texto={`${lockers.length} lockers registrados en tu red`}
        boton="Ver todos los lockers"
        icono="arrow-right"
        tono="lavanda"
        onPress={() => router.push('/lockers')}
      />

      <Seccion titulo="Resumen" subtitulo="Estado actual del parque de lockers">
        <View style={[s.fila, { gap: d.bajo ? 12 : 14 }, d.estrecho && s.columna]}>
          <StatCard valor={disponibles} etiqueta="Disponibles" color={colors.disponible} tinte={pastel.menta} />
          <StatCard valor={ocupados} etiqueta="Ocupados" color={colors.ocupado} tinte={pastel.durazno} />
          <StatCard valor={mantenimiento} etiqueta="Mantenimiento" color={colors.mantenimiento} tinte={pastel.cielo} />
        </View>
      </Seccion>

      <Vidrio tinte={pastel.menta} style={[s.ocupacion, { padding: d.estrecho ? 12 : 16, gap: d.bajo ? 10 : 14 }]}>
        <View style={s.ocupacionCabecera}>
          <View style={[s.ocupacionIcono, { width: d.estrecho ? 32 : 36, height: d.estrecho ? 32 : 36 }]}>
            <Feather name="activity" size={d.icono} color={colors.verdeOscuro} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[s.ocupacionTitulo, { fontSize: Math.max(d.texto, 13) }]}>Ocupación general</Text>
            <Text style={[s.ocupacionSub, { fontSize: Math.max(d.texto - 2, 11) }]}>{porcentajeLibre}% de los lockers está libre</Text>
          </View>
          <Text style={[s.ocupacionValor, { fontSize: d.estrecho ? 16 : 18 }]}>{porcentajeLibre}%</Text>
        </View>
        <View style={s.barra}>
          <View style={[s.barraLlena, { width: `${porcentajeLibre}%` }]} />
        </View>
      </Vidrio>

      <Seccion titulo="Estado de lockers" subtitulo="Actualizado en tiempo real">
        <ListaLockers lockers={lockers} cargando={cargando} error={error} cuadricula />
      </Seccion>
    </View>
  );
}

const s = StyleSheet.create({
  fila: { flexDirection: 'row', gap: 10 },
  columna: { flexDirection: 'column' },
  ocupacion: { padding: 16, gap: 14 },
  ocupacionCabecera: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ocupacionIcono: { width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.7)', alignItems: 'center', justifyContent: 'center' },
  ocupacionTitulo: { fontFamily: font.bold, fontSize: 14, color: colors.texto },
  ocupacionSub: { fontFamily: font.regular, fontSize: 12, color: colors.textoSuave, marginTop: 2 },
  ocupacionValor: { fontFamily: font.bold, fontSize: 18, color: colors.verdeOscuro },
  barra: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.7)', overflow: 'hidden' },
  barraLlena: { height: '100%', borderRadius: 4, backgroundColor: colors.disponible },
});
