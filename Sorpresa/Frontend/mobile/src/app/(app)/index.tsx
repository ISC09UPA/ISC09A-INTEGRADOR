import Pantalla from '@/components/ui/Pantalla';
import Encabezado from '@/components/ui/Encabezado';
import RoleToggle from '@/components/ui/RoleToggle';
import UserHome from '@/components/home/UserHome';
import AdminHome from '@/components/home/AdminHome';
import { useModo } from '@/context/ModoContext';
import { useLockers } from '@/hooks/useLockers';

export default function Inicio() {
  const { modo, esAdmin, puedeAlternar } = useModo();
  const datos = useLockers();

  return (
    <Pantalla onRefrescar={datos.recargar}>
      <Encabezado etiqueta={modo === 'admin' ? 'PANEL DE CONTROL' : 'MI ESPACIO SEGURO'} />
      {puedeAlternar && <RoleToggle />}
      {modo === 'admin' && esAdmin ? <AdminHome {...datos} /> : <UserHome {...datos} />}
    </Pantalla>
  );
}
