import { StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import Pantalla from '@/components/ui/Pantalla';
import Vidrio from '@/components/ui/Vidrio';
import Boton from '@/components/ui/Boton';
import Seccion from '@/components/ui/Seccion';
import ListaRentas from '@/components/rentas/ListaRentas';
import RentasPendientes from '@/components/rentas/RentasPendientes';
import { useAuth } from '@/context/AuthContext';
import { useDiseno } from '@/hooks/useDiseno';
import { useLockers } from '@/hooks/useLockers';
import { useRentas, useRentasActivas } from '@/hooks/useRentas';
import { colors, font, pastel } from '@/constants/tokens';

export default function Rentas() {
  const router = useRouter();
  const { usuario } = useAuth();
  const d = useDiseno();
  const esAdmin = usuario?.rol === 'Administrador';
  const mis = useRentas();
  const activas = useRentasActivas(esAdmin);
  const lockers = useLockers();

  const recargar = async () => {
    await Promise.allSettled([mis.recargar(), activas.recargar(), lockers.recargar()]);
  };

  return (
    <Pantalla onRefrescar={recargar}>
      <Vidrio tinte={pastel.menta} style={[s.cabecera, { padding: d.estrecho ? 14 : 18 }]}>
        <Text style={[s.titulo, { fontSize: d.titulo }]}>Mis rentas</Text>
        <Text style={[s.sub, { fontSize: d.texto }]}>Consulta tus rentas y crea una nueva.</Text>
      </Vidrio>

      <Boton
        titulo="Crear nueva renta"
        icono="plus"
        onPress={() => router.push('/rentas/nueva')}
      />

      <RentasPendientes />

      <Seccion titulo="Historial" subtitulo="Estado real devuelto por el backend">
        <ListaRentas
          {...mis}
          lockers={lockers.lockers}
          onVer={(id) => router.push({ pathname: '/rentas/[id]', params: { id: String(id) } })}
        />
      </Seccion>

      {esAdmin && (
        <Seccion titulo="Rentas activas" subtitulo="Solo visible para administradores">
          <ListaRentas
            {...activas}
            lockers={lockers.lockers}
            mensajeVacio="No hay rentas activas en este momento."
            onVer={(id) => router.push({ pathname: '/rentas/[id]', params: { id: String(id) } })}
          />
        </Seccion>
      )}

      <Boton
        titulo="Volver a lockers"
        variante="borde"
        icono="archive"
        onPress={() => router.push('/lockers')}
      />
    </Pantalla>
  );
}

const s = StyleSheet.create({
  cabecera: { gap: 4 },
  titulo: { fontFamily: font.bold, color: colors.texto },
  sub: { fontFamily: font.regular, color: colors.textoSuave },
});
