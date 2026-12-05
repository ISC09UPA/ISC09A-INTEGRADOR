using LockerSmart.Application.Interfaces;
using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace LockerSmart.Infrastructure.Services;

/// <summary>
/// Detecta lockers cuya Raspberry dejó de enviar latidos: registra una advertencia
/// (base para una alerta en Application Insights) y avisa a las apps por WebSocket.
/// </summary>
public sealed class MonitorLatidosWorker(
    IConfiguration configuration, IServiceScopeFactory scopeFactory, ILogger<MonitorLatidosWorker> logger,
    INotificadorTiempoReal? notificador = null) : BackgroundService
{
    private readonly INotificadorTiempoReal _notificador = notificador ?? NotificadorNulo.Instancia;
    private readonly HashSet<int> _avisados = [];

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var vigente = TimeSpan.FromSeconds(
            int.TryParse(configuration["Dispositivos:LatidoVigenteSegundos"], out var s) && s > 0 ? s : 180);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30));
        do
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var limite = DateTime.UtcNow - vigente;
                var lockers = await db.Lockers.AsNoTracking()
                    .Where(l => l.UltimoLatidoUtc != null)
                    .Select(l => new { l.Id, l.Codigo, l.UltimoLatidoUtc })
                    .ToListAsync(stoppingToken);
                foreach (var l in lockers)
                {
                    var caido = l.UltimoLatidoUtc < limite;
                    if (caido && _avisados.Add(l.Id))
                    {
                        logger.LogWarning("LOCKER_SIN_LATIDO {Codigo}: último latido {Ultimo:o}", l.Codigo, l.UltimoLatidoUtc);
                        await _notificador.NotificarAsync(new MensajeTiempoReal("locker", null, new
                        {
                            lockerId = l.Id, codigo = l.Codigo, enLinea = false, ultimoLatidoUtc = l.UltimoLatidoUtc
                        }), stoppingToken);
                    }
                    else if (!caido) _avisados.Remove(l.Id);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Error revisando latidos de lockers."); }
        } while (await EsperarAsync(timer, stoppingToken));
    }

    private static async Task<bool> EsperarAsync(PeriodicTimer timer, CancellationToken ct)
    {
        try { return await timer.WaitForNextTickAsync(ct); }
        catch (OperationCanceledException) { return false; }
    }
}
