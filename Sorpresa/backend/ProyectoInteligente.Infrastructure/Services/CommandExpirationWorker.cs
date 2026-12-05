using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using LockerSmart.Application.Interfaces;
using LockerSmart.Domain.Enums;
using LockerSmart.Infrastructure.Data;

namespace LockerSmart.Infrastructure.Services;

/// <summary>Marca como expirados los comandos que no recibieron confirmación a tiempo.</summary>
public sealed class CommandExpirationWorker(
    IConfiguration configuration,
    IServiceScopeFactory scopeFactory,
    ILogger<CommandExpirationWorker> logger,
    INotificadorTiempoReal? notificador = null) : BackgroundService
{
    private readonly INotificadorTiempoReal _notificador = notificador ?? NotificadorNulo.Instancia;

    private const int DefaultTimeoutMinutes = 2;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var timeoutMinutes = int.TryParse(
            configuration["Workers:CommandExpiration:TimeoutMinutes"], out var configuredMinutes) &&
            configuredMinutes > 0
                ? configuredMinutes
                : DefaultTimeoutMinutes;
        var timeout = TimeSpan.FromMinutes(timeoutMinutes);

        // Revisión frecuente: la app se entera rápido (WebSocket) de que la Raspberry no respondió.
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(10));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var ahora = DateTime.UtcNow;
                var limite = ahora - timeout;

                var vencidos = db.ComandosDispositivo
                    .Where(c => (c.Estado == ComandoEstado.Pendiente || c.Estado == ComandoEstado.Enviado)
                                && c.CreadoUtc < limite);
                var avisar = await vencidos.AsNoTracking()
                    .Select(c => new { c.CommandId, c.RentaId, c.UsuarioId, c.LockerCodigo })
                    .ToListAsync(stoppingToken);
                if (avisar.Count > 0)
                {
                    var expirados = await vencidos.ExecuteUpdateAsync(setters => setters
                            .SetProperty(c => c.Estado, ComandoEstado.Expirado)
                            .SetProperty(c => c.ActualizadoUtc, (DateTime?)ahora), stoppingToken);

                    if (expirados > 0)
                        logger.LogInformation("Se marcaron {Count} comandos como expirados.", expirados);
                    foreach (var c in avisar)
                        await _notificador.NotificarAsync(new MensajeTiempoReal("comando", c.UsuarioId, new
                        {
                            c.CommandId, c.RentaId, c.LockerCodigo, estado = ComandoEstado.Expirado.ToString(),
                            respuestaDispositivo = "La Raspberry no confirmó a tiempo.", actualizadoUtc = ahora
                        }), stoppingToken);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Error actualizando comandos expirados."); }

            try { await timer.WaitForNextTickAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }
}
