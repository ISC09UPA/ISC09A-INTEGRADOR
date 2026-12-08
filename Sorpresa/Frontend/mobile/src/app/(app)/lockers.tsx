import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Pantalla from '@/components/ui/Pantalla';
import ListaLockers from '@/components/lockers/ListaLockers';
import Vidrio from '@/components/ui/Vidrio';
import { useModo } from '@/context/ModoContext';
import { useLockers } from '@/hooks/useLockers';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';
import type { LockerEstado } from '@/types';

type Filtro = 'Todos' | LockerEstado;

const filtros: Filtro[] = ['Todos', 'Disponible', 'Ocupado', 'Mantenimiento'];

export default function Lockers() {
  const { modo } = useModo();
  const datos = useLockers();
  const d = useDiseno();
  const [filtro, setFiltro] = useState<Filtro>('Todos');

  const visibles = useMemo(
    () => filtro === 'Todos' ? datos.lockers : datos.lockers.filter((l) => l.estado === filtro),
    [datos.lockers, filtro],
  );

  return (
    <Pantalla onRefrescar={datos.recargar}>
      <Vidrio tinte={pastel.cielo} style={[s.cabecera, { padding: d.estrecho ? 14 : 18 }]}>
        <Text style={[s.titulo, { fontSize: d.titulo }]}>Lockers</Text>
        <Text style={[s.sub, { fontSize: d.texto }]}>
          {modo === 'admin' ? 'Estado de todos los lockers' : 'Elige un locker disponible para rentar'}
        </Text>
      </Vidrio>

      <Text style={s.filtroTitulo}>Filtrar por estado</Text>
      <Vidrio tinte={pastel.lavanda} style={[s.filtros, { padding: d.estrecho ? 5 : 6, gap: d.bajo ? 4 : 6 }]}>
        {filtros.map((f) => {
          const activo = filtro === f;
          return (
            <Pressable
              key={f}
              style={[s.filtro, { paddingVertical: d.bajo ? 7 : 9 }, activo && s.filtroActivo]}
              onPress={() => setFiltro(f)}
            >
              <Text style={[s.filtroTxt, { fontSize: d.estrecho ? 11 : 12 }, activo && s.filtroTxtActivo]}>{f}</Text>
            </Pressable>
          );
        })}
      </Vidrio>

      <ListaLockers {...datos} lockers={visibles} />
    </Pantalla>
  );
}

const s = StyleSheet.create({
  cabecera: { padding: 18, gap: 4 },
  titulo: { fontFamily: font.bold, fontSize: 28, color: colors.texto },
  sub: { fontFamily: font.regular, fontSize: 14, color: colors.textoSuave },
  filtroTitulo: { fontFamily: font.medium, fontSize: 13, color: colors.textoSuave, marginTop: 4 },
  filtros: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, padding: 6 },
  filtro: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999 },
  filtroActivo: { backgroundColor: 'rgba(255,255,255,0.8)' },
  filtroTxt: { fontFamily: font.medium, fontSize: 12, color: colors.textoSuave },
  filtroTxtActivo: { color: colors.verdeOscuro },
});
