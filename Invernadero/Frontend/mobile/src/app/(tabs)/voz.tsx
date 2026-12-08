import { ScrollView, Text, View } from 'react-native';
import { ANCHO_MAX_FORMULARIO, ESPACIO_FINAL_PESTANAS, estiloContenido, useAcomodo } from '@/hooks/useAcomodo';
import { MaterialIcons } from '@expo/vector-icons';

import { EstadoEnvio } from '@/components/voz/EstadoEnvio';
import { EstadoEspera } from '@/components/voz/EstadoEspera';
import { IndicadorGrabacion, OndasAudio } from '@/components/voz/IndicadorGrabacion';
import { RevisionGrabacion } from '@/components/voz/RevisionGrabacion';
import { Transcripcion } from '@/components/voz/Transcripcion';
import { usePermisos } from '@/hooks/usePermisos';
import { useTema } from '@/hooks/useTema';
import { useVoz } from '@/voz/VozProvider';
import { MENSAJE_SIN_PERMISO } from '../../../utils/permisos';

/**
 * Pestaña «Voz»: muestra y controla todo el proceso de grabación.
 * La grabación se inicia con el botón global de micrófono (barra de pestañas);
 * esta pantalla solo refleja el estado compartido en VozProvider.
 */
export default function Voz() {
  const tema = useTema();
  const acomodo = useAcomodo();
  const {
    estado,
    transcripcionParcial,
    grabacion,
    inicioMs,
    gesto,
    enviando,
    aviso,
    simulado,
    resultado,
    confirmarYEnviar,
    eliminarGrabacion,
    nuevaGrabacion,
  } = useVoz();

  const sobreZona = gesto.zonaActiva;
  const { puedeControlar } = usePermisos();

  if (!puedeControlar) {
    return (
      <View
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 8, backgroundColor: tema.surface }}
      >
        <MaterialIcons name="lock" size={40} color={tema.onSurfaceVariant} />
        <Text style={{ fontSize: 18, fontWeight: '600', color: tema.onSurface, textAlign: 'center' }}>
          Comandos por voz no disponibles
        </Text>
        <Text style={{ fontSize: 14, color: tema.onSurfaceVariant, textAlign: 'center' }}>
          Tu cuenta es de visitante: puedes ver el invernadero pero no controlarlo. {MENSAJE_SIN_PERMISO}.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: tema.surface }}>
      {aviso ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            margin: 16,
            marginLeft: acomodo.margenIzquierdo,
            marginRight: acomodo.margenDerecho,
            marginBottom: 0,
            padding: 12,
            borderRadius: 12,
            backgroundColor: tema.tertiaryContainer,
          }}
        >
          <Text style={{ fontSize: 14, color: tema.onTertiaryContainer }}>{aviso}</Text>
        </View>
      ) : null}

      <ScrollView
        contentContainerStyle={{
          ...estiloContenido(acomodo, { abajo: ESPACIO_FINAL_PESTANAS, anchoMax: ANCHO_MAX_FORMULARIO + 120, separacion: 0 }),
          flexGrow: 1,
          justifyContent: 'center',
        }}
        showsVerticalScrollIndicator={false}
        // Durante la grabación no hay nada que desplazar: evita roces con el gesto.
        scrollEnabled={estado !== 'recording'}
      >
        {estado === 'idle' ? <EstadoEspera /> : null}

        {estado === 'recording' ? (
          <View style={{ gap: 20 }}>
            <IndicadorGrabacion inicioMs={inicioMs} />
            <OndasAudio activo />

            <View style={{ alignItems: 'center', gap: 4 }}>
              <Text style={{ fontSize: 18, fontWeight: '600', color: tema.onSurface }}>
                Te estamos escuchando...
              </Text>
            </View>

            {transcripcionParcial ? (
              <Transcripcion
                texto={transcripcionParcial}
                enProgreso
                simulada={simulado.reconocimiento}
              />
            ) : (
              <Text style={{ fontSize: 13, textAlign: 'center', color: tema.onSurfaceVariant }}>
                Di una orden en español o inglés: «riega la planta», «apaga el ventilador», «prende la luz», «toma una foto», «¿hay
                agua?»… o «water the plant», «turn off the fan», «turn on the light», «take a photo», «status». Azure Speech la
                transcribe al enviar.
              </Text>
            )}

            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                paddingVertical: 10,
                paddingHorizontal: 14,
                borderRadius: 12,
                backgroundColor: sobreZona ? tema.errorContainer : tema.surfaceContainerLow,
              }}
            >
              <MaterialIcons
                name={sobreZona ? 'close' : 'pan-tool'}
                size={20}
                color={sobreZona ? tema.onErrorContainer : tema.onSurfaceVariant}
              />
              <Text
                style={{
                  flexShrink: 1,
                  fontSize: 14,
                  fontWeight: '600',
                  color: sobreZona ? tema.onErrorContainer : tema.onSurfaceVariant,
                }}
              >
                {sobreZona ? 'Suelta para cancelar la grabación' : 'Suelta el botón para terminar'}
              </Text>
            </View>
          </View>
        ) : null}

        {estado === 'review' && grabacion ? (
          <RevisionGrabacion
            grabacion={grabacion}
            enviando={enviando}
            transcripcionSimulada={simulado.reconocimiento}
            onConfirmar={() => void confirmarYEnviar()}
            onEliminar={eliminarGrabacion}
          />
        ) : null}

        {estado === 'sent' || estado === 'processing' ? (
          <EstadoEnvio
            fase={estado}
            grabacion={grabacion}
            resultado={resultado}
            envioSimulado={simulado.envio}
            transcripcionSimulada={simulado.reconocimiento}
            onNueva={nuevaGrabacion}
          />
        ) : null}
      </ScrollView>
    </View>
  );
}
