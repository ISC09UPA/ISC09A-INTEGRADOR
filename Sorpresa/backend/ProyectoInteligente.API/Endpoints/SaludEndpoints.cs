using System.Diagnostics;
using LockerSmart.API.TiempoReal;
using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace LockerSmart.API.Endpoints;

public static class SaludEndpoints
{
    /// <summary>
    /// GET /api/salud (anónimo): la app lo usa para saber si hay conexión con el backend,
    /// medir la latencia y sincronizar su reloj con <c>servidorUtc</c>.
    /// </summary>
    public static void MapSaludEndpoints(this WebApplication app)
    {
        app.MapGet("/api/salud", async (AppDbContext db, CentralTiempoReal tiempoReal, CancellationToken ct) =>
        {
            var reloj = Stopwatch.StartNew();
            bool baseDatos;
            using (var plazo = CancellationTokenSource.CreateLinkedTokenSource(ct))
            {
                plazo.CancelAfter(TimeSpan.FromSeconds(2));
                try { baseDatos = await db.Database.CanConnectAsync(plazo.Token); }
                catch (Exception) when (!ct.IsCancellationRequested) { baseDatos = false; }
            }
            var cuerpo = new
            {
                estado = baseDatos ? "ok" : "degradado",
                servidorUtc = DateTime.UtcNow,
                baseDatos = new { ok = baseDatos, ms = reloj.ElapsedMilliseconds },
                tiempoReal = new { conectados = tiempoReal.Conectados }
            };
            return baseDatos ? Results.Ok(cuerpo) : Results.Json(cuerpo, statusCode: StatusCodes.Status503ServiceUnavailable);
        }).AllowAnonymous();
    }
}
