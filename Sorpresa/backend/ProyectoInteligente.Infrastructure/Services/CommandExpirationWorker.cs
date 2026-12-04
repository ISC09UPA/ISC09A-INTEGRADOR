using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using LockerSmart.Domain.Enums;
using LockerSmart.Infrastructure.Data;

namespace LockerSmart.Infrastructure.Services;

/// <summary>Marca como expirados los comandos que no recibieron confirmación a tiempo.</summary>
public sealed class CommandExpirationWorker(
    IConfiguration configuration,
    IServiceScopeFactory scopeFactory,
    ILogger<CommandExpirationWorker> logger) : BackgroundService
{
    private const int DefaultTimeoutMinutes = 2;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var timeoutMinutes = int.TryParse(
            configuration["Workers:CommandExpiration:TimeoutMinutes"], out var configuredMinutes) &&
            configuredMinutes > 0
                ? configuredMinutes
                : DefaultTimeoutMinutes;
        var timeout = TimeSpan.FromMinutes(timeoutMinutes);

        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(30));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var ahora = DateTime.UtcNow;
                var limite = ahora - timeout;

                var expirados = await db.ComandosDispositivo
                    .Where(c => (c.Estado == ComandoEstado.Pendiente || c.Estado == ComandoEstado.Enviado)
                                && c.CreadoUtc < limite)
                    .ExecuteUpdateAsync(setters => setters
                        .SetProperty(c => c.Estado, ComandoEstado.Expirado)
                        .SetProperty(c => c.ActualizadoUtc, (DateTime?)ahora), stoppingToken);

                if (expirados > 0)
                    logger.LogInformation("Se marcaron {Count} comandos como expirados.", expirados);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Error actualizando comandos expirados."); }

            try { await timer.WaitForNextTickAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }
}
