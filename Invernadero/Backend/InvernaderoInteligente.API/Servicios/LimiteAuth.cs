using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InvernaderoInteligente.API.Servicios;

/// <summary>
/// Rate limiting (ventana fija de 1 minuto):
/// <list type="bullet">
/// <item><see cref="Politica"/>: login y registro por IP, para frenar fuerza bruta y altas masivas.
/// En App Service (Linux) la IP real del cliente llega por X-Forwarded-For (ASPNETCORE_FORWARDEDHEADERS_ENABLED).</item>
/// <item><see cref="PoliticaAzure"/>: lo que gasta cuota de Azure (Custom Vision, Speech, Azure ML, Azure Maps),
/// por usuario y por endpoint: cada endpoint tiene su propio cupo.</item>
/// <item><see cref="PoliticaTeselas"/>: teselas del mapa por usuario (un mapa pide muchas de golpe).</item>
/// </list>
/// </summary>
public static class LimiteAuth
{
    public const string Politica = "auth";
    public const string PoliticaAzure = "azure";
    public const string PoliticaTeselas = "teselas";

    public static IServiceCollection AgregarLimiteAuth(
        this IServiceCollection services, int porMinuto, int azurePorMinuto = 20, int teselasPorMinuto = 300) =>
        services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            o.AddPolicy(Politica, http => VentanaDeUnMinuto(
                http.Connection.RemoteIpAddress?.ToString() ?? "desconocida", porMinuto));
            o.AddPolicy(PoliticaAzure, http => VentanaDeUnMinuto(
                $"{Usuario(http)}|{http.GetEndpoint()?.DisplayName}", azurePorMinuto));
            o.AddPolicy(PoliticaTeselas, http => VentanaDeUnMinuto(Usuario(http), teselasPorMinuto));
            o.OnRejected = async (contexto, ct) =>
            {
                var http = contexto.HttpContext;
                if (contexto.Lease.TryGetMetadata(MetadataName.RetryAfter, out var espera))
                    http.Response.Headers.RetryAfter = ((int)Math.Ceiling(espera.TotalSeconds)).ToString();
                await http.RequestServices.GetRequiredService<IProblemDetailsService>().WriteAsync(new ProblemDetailsContext
                {
                    HttpContext = http,
                    ProblemDetails = new ProblemDetails
                    {
                        Status = StatusCodes.Status429TooManyRequests,
                        Title = "Demasiados intentos",
                        Detail = http.Request.Path.StartsWithSegments("/api/Auth")
                            ? "Hiciste demasiados intentos. Espera un minuto y vuelve a intentarlo."
                            : "Hiciste demasiadas solicitudes seguidas. Espera un minuto y vuelve a intentarlo."
                    }
                });
            };
        });

    /// <summary>Usuario de la sesión (claim sub); sin sesión, la IP.</summary>
    private static string Usuario(HttpContext http) =>
        http.User.FindFirst("sub")?.Value is { } sub
            ? $"u:{sub}"
            : $"ip:{http.Connection.RemoteIpAddress?.ToString() ?? "desconocida"}";

    private static RateLimitPartition<string> VentanaDeUnMinuto(string clave, int porMinuto) =>
        RateLimitPartition.GetFixedWindowLimiter(clave, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = Math.Max(1, porMinuto),
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0
        });
}
