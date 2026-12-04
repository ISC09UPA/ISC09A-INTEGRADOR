import { useMemo, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import Pantalla from '@/components/ui/Pantalla';
import Vidrio from '@/components/ui/Vidrio';
import Campo from '@/components/ui/Campo';
import Boton from '@/components/ui/Boton';
import { crearRenta } from '@/api/rentasService';
import { mensajeError } from '@/api/errores';
import { modoVista } from '@/constants/demo';
import { MENSAJE_RENTAS_DEMO, useRentas } from '@/hooks/useRentas';
import { useLockers } from '@/hooks/useLockers';
import { useDiseno } from '@/hooks/useDiseno';
import { colors, font, pastel } from '@/constants/tokens';
import { formatearPeso } from '@/utils/fechas';
import type { Renta } from '@/types';

export default function NuevaRenta() {
  const router = useRouter();
  const d = useDiseno();
  const mis = useRentas();
  const lockers = useLockers();
  const [peso, setPeso] = useState('');
  const [duracion, setDuracion] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [creada, setCreada] = useState<Renta | null>(null);

  const locker = useMemo(
    () => lockers.lockers.find((l) => l.id === creada?.lockerId),
    [creada, lockers.lockers],
  );

  const crear = async () => {
    setError('');
    setCreada(null);

    const pesoKg = Number(peso.replace(',', '.'));
    const horas = Number(duracion);

    if (
      !peso.trim() ||
      !duracion.trim() ||
      !Number.isFinite(pesoKg) ||
      !Number.isFinite(horas) ||
      pesoKg <= 0 ||
      !Number.isInteger(horas) ||
      horas <= 0
    ) {
      setError('Ingresa un peso mayor que cero y una duración entera mayor que cero.');
      return;
    }

    setEnviando(true);
    try {
      const renta = await crearRenta({ pesoDeclaradoKg: pesoKg, duracionHoras: horas });
      setCreada(renta);
      setPeso('');
      setDuracion('');
      await Promise.allSettled([mis.recargar(), lockers.recargar()]);
    } catch (e) {
      setError(mensajeError(e));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Pantalla>
      <Vidrio tinte={pastel.menta} style={[s.cabecera, { padding: d.estrecho ? 14 : 18 }]}>
        <Text style={[s.titulo, { fontSize: d.titulo }]}>Nueva renta</Text>
        <Text style={[s.sub, { fontSize: d.texto }]}>
          El backend asigna el locker disponible con capacidad suficiente.
        </Text>
      </Vidrio>

      <Vidrio
        tinte={colors.superficie}
        style={[s.forma, { padding: d.estrecho ? 14 : 18, gap: d.bajo ? 10 : 14 }]}
      >
        <Campo
          label="Peso declarado (kg)"
          placeholder="Ej. 4.5"
          keyboardType="decimal-pad"
          value={peso}
          onChangeText={(texto) => { setPeso(texto); setCreada(null); }}
        />
        <Campo
          label="Duración (horas)"
          placeholder="Ej. 24"
          keyboardType="numeric"
          value={duracion}
          onChangeText={(texto) => { setDuracion(texto); setCreada(null); }}
        />

        {(!!error || modoVista) && (
          <Vidrio tinte={pastel.rosa} style={s.error}>
            <Text style={s.errorTexto}>{modoVista ? MENSAJE_RENTAS_DEMO : error}</Text>
          </Vidrio>
        )}

        <Boton
          titulo="Crear renta"
          icono="plus"
          onPress={crear}
          cargando={enviando}
          disabled={modoVista}
        />
      </Vidrio>

      {!!creada && (
        <Vidrio tinte={pastel.cielo} style={[s.confirmacion, { padding: d.estrecho ? 14 : 18 }]}>
          <Feather name="check-circle" size={d.icono + 4} color={colors.verdeOscuro} />
          <Text style={[s.confirmacionTitulo, { fontSize: d.estrecho ? 15 : 17 }]}>
            Renta #{creada.id} creada
          </Text>
          <Text style={[s.confirmacionTexto, { fontSize: d.texto }]}>
            Locker asignado: {locker?.codigo ?? `#${creada.lockerId}`}
          </Text>
          <Text style={[s.confirmacionTexto, { fontSize: d.texto }]}>
            Peso declarado: {formatearPeso(creada.pesoDeclaradoKg)}
          </Text>
          <Boton
            titulo="Ver detalle de la renta"
            icono="arrow-right"
            onPress={() => router.push({
              pathname: '/rentas/[id]',
              params: { id: String(creada.id) },
            })}
          />
          <Boton
            titulo="Ver mis rentas"
            variante="borde"
            onPress={() => router.push('/rentas')}
          />
        </Vidrio>
      )}

      <Boton
        titulo="Volver al listado de lockers"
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
  forma: { gap: 14 },
  error: { padding: 12 },
  errorTexto: { fontFamily: font.regular, fontSize: 13, color: colors.alerta },
  confirmacion: { gap: 10 },
  confirmacionTitulo: { fontFamily: font.bold, color: colors.texto },
  confirmacionTexto: { fontFamily: font.regular, color: colors.textoSuave },
});
