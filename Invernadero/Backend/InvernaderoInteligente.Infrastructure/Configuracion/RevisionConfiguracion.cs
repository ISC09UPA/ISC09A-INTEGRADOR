using System.Text;

namespace InvernaderoInteligente.Infrastructure.Configuracion;

/// <summary>
/// Obligatoria: sin ella la API no arranca en producción.
/// Opcional: la API arranca, pero esa función responde "no configurado".
/// </summary>
public enum Importancia
{
    Obligatoria,
    Opcional
}

/// <param name="Servicio">Nombre corto (ej. "Comandos a la Raspberry").</param>
/// <param name="Para">Qué deja de funcionar si falta.</param>
/// <param name="Faltantes">Variables de App Service que faltan o no son válidas (nunca sus valores).</param>
public sealed record EstadoServicio(
    string Servicio,
    string Para,
    Importancia Importancia,
    IReadOnlyList<string> Faltantes)
{
    public bool Configurado => Faltantes.Count == 0;
}

/// <summary>
/// Lista única de la configuración que necesita la API (variables de App Service).
/// Solo revisa si cada valor existe y tiene un formato válido; nunca devuelve ni registra los valores.
/// </summary>
public static class RevisionConfiguracion
{
    public const int BytesMinimosJwt = 32;

    /// <param name="leer">Lee una clave con ":" (ej. builder.Configuration[clave]).</param>
    public static IReadOnlyList<EstadoServicio> Revisar(Func<string, string?> leer)
    {
        ArgumentNullException.ThrowIfNull(leer);

        return
        [
            Servicio("Base de datos", "Guardar lecturas, riegos, usuarios y alertas", Importancia.Obligatoria, f =>
            {
                Requerida(leer, f, "ConnectionStrings:Invernadero");
                if (!string.Equals(leer("Database:Provider"), "SqlServer", StringComparison.OrdinalIgnoreCase))
                    f.Add($"{Variable("Database:Provider")} (debe ser SqlServer)");
            }),
            Servicio("API key de telemetría", "Que la Function pueda guardar lecturas y riegos", Importancia.Obligatoria, f =>
                Requerida(leer, f, "TelemetriaApi:ApiKey")),
            Servicio("Inicio de sesión (JWT)", "Que las sesiones sigan válidas después de reiniciar la API", Importancia.Obligatoria, f =>
            {
                var llave = leer("Auth:JwtKey");
                if (string.IsNullOrWhiteSpace(llave))
                    f.Add(Variable("Auth:JwtKey"));
                else if (Encoding.UTF8.GetByteCount(llave) < BytesMinimosJwt)
                    f.Add($"{Variable("Auth:JwtKey")} (mínimo {BytesMinimosJwt} caracteres)");
            }),
            Servicio("Admin inicial", "Crear la primera cuenta admin (solo hace falta la primera vez)", Importancia.Opcional, f =>
                Requerida(leer, f, "Auth:AdminPassword")),
            Servicio("Comandos a la Raspberry", "Regar, ventilador, modo automático, paro, estado y voz", Importancia.Opcional, f =>
            {
                var llave = leer("IoTHub:Key");
                if (string.IsNullOrWhiteSpace(llave))
                    f.Add(Variable("IoTHub:Key"));
                else if (!EsBase64(llave))
                    f.Add($"{Variable("IoTHub:Key")} (no es Base64 válido)");
            }),
            // Sin AzureMl__* la predicción corre con el modelo local (ONNX): solo se revisa si se configuró a medias
            Servicio("Predicción (endpoint de Azure ML, opcional)", "Próximo riego, crecimiento y umbral sugerido; sin endpoint se usa el modelo local", Importancia.Opcional, f =>
            {
                var uri = leer("AzureMl:ScoringUri");
                var llave = leer("AzureMl:Key");
                if (string.IsNullOrWhiteSpace(uri) && string.IsNullOrWhiteSpace(llave))
                    return;
                if (string.IsNullOrWhiteSpace(uri))
                    f.Add(Variable("AzureMl:ScoringUri"));
                else if (!EsUrlHttps(uri))
                    f.Add($"{Variable("AzureMl:ScoringUri")} (debe ser una URL https)");
                Requerida(leer, f, "AzureMl:Key");
            }),
            Servicio("Diagnóstico con foto (Custom Vision)", "Especie y estado de la planta desde la cámara de la app", Importancia.Opcional, f =>
            {
                var endpoint = leer("CustomVision:PredictionEndpoint");
                if (string.IsNullOrWhiteSpace(endpoint))
                    f.Add(Variable("CustomVision:PredictionEndpoint"));
                else if (!EsUrlHttps(endpoint))
                    f.Add($"{Variable("CustomVision:PredictionEndpoint")} (debe ser una URL https)");
                Requerida(leer, f,
                    "CustomVision:PredictionKey",
                    "CustomVision:Especies:ProjectId",
                    "CustomVision:Especies:PublishedName",
                    "CustomVision:Estado:ProjectId",
                    "CustomVision:Estado:PublishedName");
            }),
            Servicio("Fotos (Blob Storage)", "Guardar las fotos de la cámara de la Raspberry y del teléfono", Importancia.Opcional, f =>
            {
                var url = leer("Fotos:BlobUrl");
                if (string.IsNullOrWhiteSpace(url))
                    f.Add(Variable("Fotos:BlobUrl"));
                else if (!EsUrlHttps(url))
                    f.Add($"{Variable("Fotos:BlobUrl")} (debe ser una URL https)");
            }),
            Servicio("Voz (Azure Speech)", "Comandos por voz", Importancia.Opcional, f =>
            {
                Requerida(leer, f, "AzureSpeech:Key");
                if (string.IsNullOrWhiteSpace(leer("AzureSpeech:Region")) && string.IsNullOrWhiteSpace(leer("AzureSpeech:Endpoint")))
                    f.Add($"{Variable("AzureSpeech:Region")} (o {Variable("AzureSpeech:Endpoint")})");
            }),
            Servicio("Mapa de viveros (Azure Maps)", "Viveros cercanos y teselas del mapa", Importancia.Opcional, f =>
                Requerida(leer, f, "AzureMaps:Key")),
            Servicio("Correo (ACS)", "Código de verificación del registro (sin esto nadie puede crear cuenta) y correos de alertas críticas", Importancia.Opcional, f =>
            {
                Requerida(leer, f, "AcsEmail:ConnectionString");
                // Remitente completo, o el dominio propio (para después)
                if (string.IsNullOrWhiteSpace(leer("AcsEmail:Remitente")) && string.IsNullOrWhiteSpace(leer("AcsEmail:Dominio")))
                    f.Add($"{Variable("AcsEmail:Remitente")} (o {Variable("AcsEmail:Dominio")})");
            }),
            Servicio("CORS", "Usar la app desde el navegador (no afecta a Android/iOS)", Importancia.Opcional, f =>
                Requerida(leer, f, "Cors:AllowedOrigins"))
        ];
    }

    /// <summary>"Auth:JwtKey" → "Auth__JwtKey" (nombre con el que se escribe en App Service).</summary>
    public static string Variable(string clave) => clave.Replace(":", "__", StringComparison.Ordinal);

    private static EstadoServicio Servicio(string nombre, string para, Importancia importancia, Action<List<string>> revisar)
    {
        var faltantes = new List<string>();
        revisar(faltantes);
        return new EstadoServicio(nombre, para, importancia, faltantes);
    }

    private static void Requerida(Func<string, string?> leer, List<string> faltantes, params string[] claves)
    {
        foreach (var clave in claves)
        {
            if (string.IsNullOrWhiteSpace(leer(clave)))
                faltantes.Add(Variable(clave));
        }
    }

    private static bool EsUrlHttps(string valor) =>
        Uri.TryCreate(valor, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps;

    private static bool EsBase64(string valor)
    {
        var buffer = new byte[valor.Length];
        return Convert.TryFromBase64String(valor, buffer, out var bytes) && bytes > 0;
    }
}
