import { PantallaLogin } from '@/components/cruce/pantalla-login';
import { Pantalla } from '@/components/cruce/pantalla';
import { TuCuenta } from '@/components/cruce/cuenta';
import { useSesion } from '@/hooks/use-sesion';

/**
 * Pestana "Acceso". Sin sesion (usuario normal) muestra el inicio de sesion
 * del personal; con sesion, la cuenta propia (cambiar contrasena y salir).
 */
export default function CuentaScreen() {
  const { esCiudadano } = useSesion();
  if (esCiudadano) return <PantallaLogin />;
  return (
    <Pantalla titulo="Mi cuenta">
      <TuCuenta />
    </Pantalla>
  );
}
