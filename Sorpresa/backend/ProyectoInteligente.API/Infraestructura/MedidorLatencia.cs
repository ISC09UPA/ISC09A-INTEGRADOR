using System.Diagnostics;

namespace LockerSmart.API.Infraestructura;

/// <summary>
/// Mide cada petición HTTP y la publica en <c>Server-Timing</c> y
/// <c>X-Tiempo-Respuesta-Ms</c>. Registra advertencia cuando se supera el objetivo
/// (<c>Latencia:ObjetivoMs</c>, 2000 ms por defecto) para detectar cuellos de botella.
/// </summary>
public sealed class MedidorLatencia(RequestDelegate siguiente, IConfiguration configuracion, ILogger<MedidorLatencia> logger)
{
    private readonly int _objetivoMs = configuracion.GetValue("Latencia:ObjetivoMs", 2000);

    public async Task InvokeAsync(HttpContext http)
    {
        // Las conexiones WebSocket duran toda la sesión: no son peticiones que medir.
        if (string.Equals(http.Request.Headers.Upgrade, "websocket", StringComparison.OrdinalIgnoreCase))
        { await siguiente(http); return; }

        var reloj = Stopwatch.StartNew();
        http.Response.OnStarting(() =>
        {
            var ms = reloj.Elapsed.TotalMilliseconds;
            http.Response.Headers["Server-Timing"] = $"app;dur={ms:0.0}";
            http.Response.Headers["X-Tiempo-Respuesta-Ms"] = ((long)ms).ToString();
            return Task.CompletedTask;
        });
        try
        {
            await siguiente(http);
        }
        finally
        {
            var ms = reloj.ElapsedMilliseconds;
            if (ms > _objetivoMs)
                logger.LogWarning("Latencia {Ms} ms > objetivo {Objetivo} ms en {Metodo} {Ruta} ({Estado})",
                    ms, _objetivoMs, http.Request.Method, http.Request.Path, http.Response.StatusCode);
        }
    }
}
