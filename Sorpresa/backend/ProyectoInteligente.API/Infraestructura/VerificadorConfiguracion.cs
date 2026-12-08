namespace LockerSmart.API.Infraestructura;

/// <summary>
/// Revisa al arrancar qué claves de configuración faltan y las lista SOLO por nombre
/// (nunca muestra valores). Las obligatorias detienen el arranque con un mensaje claro;
/// las de funciones opcionales solo generan una advertencia.
///
/// En local los secretos vienen de .NET User Secrets (herramientas\configurar_user_secrets.ps1);
/// en Azure, de App Service → Variables de entorno (formato Seccion__Clave).
/// </summary>
public static class VerificadorConfiguracion
{
    public sealed record Faltante(string Clave, string Funcion);

    public sealed record Resultado(IReadOnlyList<Faltante> Obligatorias, IReadOnlyList<Faltante> Opcionales);

    public static Resultado Revisar(IConfiguration cfg, string proveedorFacial)
    {
        var obligatorias = new List<Faltante>();
        var opcionales = new List<Faltante>();

        void Requerir(string clave, string funcion)
        {
            if (string.IsNullOrWhiteSpace(cfg[clave])) obligatorias.Add(new(clave, funcion));
        }

        void Sugerir(string clave, string funcion)
        {
            if (string.IsNullOrWhiteSpace(cfg[clave])) opcionales.Add(new(clave, funcion));
        }

        Requerir("ConnectionStrings:DefaultConnection", "base de datos");
        Requerir("Jwt:Key", "inicio de sesión (tokens)");
        Requerir("Jwt:Issuer", "inicio de sesión (tokens)");
        Requerir("Jwt:Audience", "inicio de sesión (tokens)");
        if (cfg.GetValue<bool>("DatabaseInitializer:Enabled"))
            Requerir("Admin:Password", "administrador inicial (DatabaseInitializer)");

        // AzureServiceBusMessagingService siempre se registra y exige la cadena (comandos a la Raspberry).
        Requerir("AzureServiceBus:ConnectionString", "comandos/eventos Service Bus (Raspberry)");
        Sugerir("AzureBlobStorage:ConnectionString", "fotos de registro");

        if (cfg.GetValue<bool>("FaceRecognition:Enabled"))
        {
            if (proveedorFacial.Equals("CustomVision", StringComparison.OrdinalIgnoreCase))
            {
                foreach (var clave in new[] { "ProjectId", "PredictionEndpoint", "PredictionKey", "PublishedName" })
                    Sugerir($"CustomVision:{clave}", "login facial (Custom Vision)");
                foreach (var clave in new[] { "TrainingEndpoint", "TrainingKey" })
                    Sugerir($"CustomVision:{clave}", "registro con foto (Custom Vision)");
            }
            else
            {
                Sugerir("AzureFace:Endpoint", "login facial (Azure Face)");
                Sugerir("AzureFace:Key", "login facial (Azure Face)");
            }
        }

        if (!string.IsNullOrWhiteSpace(cfg["Correo:Smtp:Host"]))
        {
            Sugerir("Correo:Smtp:Usuario", "recuperar contraseña (correo)");
            Sugerir("Correo:Smtp:Password", "recuperar contraseña (correo)");
            Sugerir("Correo:Smtp:Remitente", "recuperar contraseña (correo)");
        }
        else
        {
            opcionales.Add(new("Correo:Smtp:Host", "recuperar contraseña (correo)"));
        }

        return new Resultado(obligatorias, opcionales);
    }

    /// <summary>
    /// ¿Están las claves mínimas del proveedor facial? Si no, la API no registra el servicio facial
    /// (el login con contraseña sigue funcionando y el facial responde "no disponible").
    /// </summary>
    public static bool ProveedorFacialListo(IConfiguration cfg, string proveedorFacial) =>
        (proveedorFacial.Equals("CustomVision", StringComparison.OrdinalIgnoreCase)
            ? new[] { "CustomVision:ProjectId", "CustomVision:PredictionEndpoint", "CustomVision:PredictionKey", "CustomVision:PublishedName" }
            : new[] { "AzureFace:Endpoint", "AzureFace:Key" })
        .All(clave => !string.IsNullOrWhiteSpace(cfg[clave]));

    /// <summary>Texto con los nombres faltantes, agrupados por función. Nunca incluye valores.</summary>
    public static string Describir(IEnumerable<Faltante> faltantes) =>
        string.Join("; ", faltantes
            .GroupBy(f => f.Funcion)
            .Select(g => $"{g.Key}: {string.Join(", ", g.Select(f => f.Clave))}"));

    public static string Ayuda(bool enAzure) => enAzure
        ? "Agrégalas en App Service → Configuración → Variables de entorno (usa '__' en lugar de ':', p. ej. Jwt__Key)."
        : "Agrégalas con: powershell -ExecutionPolicy Bypass -File backend\\herramientas\\configurar_user_secrets.ps1";
}
