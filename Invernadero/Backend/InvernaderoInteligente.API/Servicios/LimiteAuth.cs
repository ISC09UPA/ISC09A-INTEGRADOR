using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace InvernaderoInteligente.API.Servicios;

/// <summary>
/// Rate limiting de login y registro: ventana fija por IP para frenar fuerza bruta y altas masivas.
/// En App Service (Linux) la IP real del cliente llega por X-Forwarded-For (ASPNETCORE_FORWARDEDHEADERS_ENABLED).
/// </summary>
public static class LimiteAuth
{
    public const string Politica = "auth";

    public static IServiceCollection AgregarLimiteAuth(this IServiceCollection services, int porMinuto) =>
        services.AddRateLimiter(o =>
        {
            o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            o.AddPolicy(Politica, http => RateLimitPartition.GetFixedWindowLimiter(
                http.Connection.RemoteIpAddress?.ToString() ?? "desconocida",
                _ => new FixedWindowRateLimiterOptions
                {
                    PermitLimit = Math.Max(1, porMinuto),
                    Window = TimeSpan.FromMinutes(1),
                    QueueLimit = 0
                }));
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
                        Detail = "Hiciste demasiados intentos. Espera un minuto y vuelve a intentarlo."
                    }
                });
            };
        });
}
