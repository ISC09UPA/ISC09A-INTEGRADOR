import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useTema } from '@/hooks/useTema';
import { urlBaseApi } from '../../../services/backendApi';
import { obtenerTokenTeselas, type PuntoMapa } from '../../../services/viverosService';
import type { Vivero } from '../../../types';
import { htmlMapa, leerMensaje, origenDe, scriptNuevoToken } from './htmlMapa';

// Mapa con Leaflet (empaquetado en la app) dentro de un WebView. Las teselas de Azure Maps llegan por la API
// (/api/Viveros/teselas/z/x/y.png) con un token corto que solo sirve para eso: el token de sesión nunca entra
// al WebView. El token dura 10 min: se renueva cada 8 min o cuando una tesela responde 401.

interface Props {
  usuario: PuntoMapa;
  viveros: Vivero[];
  /** Vivero resaltado (se centra el mapa en él). */
  seleccionado?: string | null;
  onSeleccionar?: (id: string) => void;
}

const RENOVAR_TOKEN_MS = 8 * 60_000;

export default function NurseryMap(props: Props) {
  const tema = useTema();
  // WebView<object>: con el genérico por defecto (undefined) los tipos de las props quedan en never
  const webView = useRef<WebView<object>>(null);
  const origen = origenDe(urlBaseApi);

  const token = useQuery({
    queryKey: ['viveros', 'tokenTeselas'],
    queryFn: obtenerTokenTeselas,
    enabled: origen !== null,
    refetchInterval: RENOVAR_TOKEN_MS,
    gcTime: 0,
  });

  // El HTML se arma con el primer token; los siguientes se inyectan sin recargar el mapa
  const [tokenInicial, setTokenInicial] = useState<string | null>(null);
  const tokenActual = token.data?.token ?? null;
  if (tokenInicial === null && tokenActual !== null) setTokenInicial(tokenActual);

  useEffect(() => {
    if (tokenActual && tokenInicial && tokenActual !== tokenInicial)
      webView.current?.injectJavaScript(scriptNuevoToken(tokenActual));
  }, [tokenActual, tokenInicial]);

  const fuente = useMemo(
    () =>
      origen && tokenInicial
        ? {
            html: htmlMapa({
              usuario: props.usuario,
              viveros: props.viveros.map((v) => ({ id: v.id, nombre: v.nombre, lat: v.latitud, lon: v.longitud, km: v.distanciaKm })),
              seleccionado: props.seleccionado ?? null,
              color: tema.primary,
              urlApi: origen,
              tokenTeselas: tokenInicial,
            }),
            baseUrl: origen,
          }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [origen, tokenInicial, props.usuario.latitud, props.usuario.longitud, props.viveros, props.seleccionado, tema.primary],
  );

  if (!origen) {
    return <Aviso texto="Configura la URL de la API para ver el mapa." />;
  }
  if (!fuente) {
    return <Aviso texto={token.isError ? 'No se pudo cargar el mapa. Revisa tu conexión.' : 'Cargando mapa…'} />;
  }

  return (
    <WebView
      ref={webView}
      source={fuente}
      originWhitelist={[origen]}
      onShouldStartLoadWithRequest={(r) => r.url === 'about:blank' || r.url.toLowerCase().startsWith(origen)}
      javaScriptCanOpenWindowsAutomatically={false}
      setSupportMultipleWindows={false}
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      style={{ flex: 1 }}
      onMessage={(e) => {
        const mensaje = leerMensaje(e.nativeEvent.data);
        if (mensaje?.tipo === 'seleccionar') props.onSeleccionar?.(mensaje.id);
        else if (mensaje?.tipo === 'renovarToken') void token.refetch();
      }}
      accessibilityLabel="Mapa de viveros cercanos"
    />
  );
}

function Aviso({ texto }: { texto: string }) {
  const tema = useTema();
  return (
    <View className="flex-1 items-center justify-center p-4" style={{ backgroundColor: tema.surfaceContainerLow }}>
      <Text style={{ color: tema.onSurfaceVariant }}>{texto}</Text>
    </View>
  );
}
