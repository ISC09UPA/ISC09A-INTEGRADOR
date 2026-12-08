using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using LockerSmart.Application.Interfaces;
using LockerSmart.Domain.Enums;
using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace LockerSmart.Infrastructure.Services;

/// <summary>Marca automáticamente como excedidas las rentas cuyo horario terminó.</summary>
public sealed class RentaExpirationWorker(
    IServiceScopeFactory scopeFactory, ILogger<RentaExpirationWorker> logger,
    INotificadorTiempoReal? notificador = null) : BackgroundService
{
    private readonly INotificadorTiempoReal _notificador = notificador ?? NotificadorNulo.Instancia;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromMinutes(1));
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                var ahora = DateTime.UtcNow;

                // Aviso previo: 30 minutos antes del fin (una sola vez por renta).
                var porVencer = await db.Rentas
                    .Where(r => r.Estado == RentaEstado.Activa && !r.AvisoVencimientoEnviado &&
                                r.Fin > ahora && r.Fin <= ahora.AddMinutes(30))
                    .ToListAsync(stoppingToken);
                foreach (var renta in porVencer) renta.AvisoVencimientoEnviado = true;
                if (porVencer.Count > 0)
                {
                    await db.SaveChangesAsync(stoppingToken);
                    foreach (var renta in porVencer)
                        await _notificador.NotificarAsync(new MensajeTiempoReal("renta", renta.UsuarioId, new
                        {
                            rentaId = renta.Id, estado = "PorVencer", renta.Fin
                        }), stoppingToken);
                }
                var vencidas = await db.Rentas.Where(r => r.Estado == RentaEstado.Activa && r.Fin <= ahora).ToListAsync(stoppingToken);
                foreach (var renta in vencidas) renta.Estado = RentaEstado.Excedida;
                if (vencidas.Count > 0)
                {
                    await db.SaveChangesAsync(stoppingToken);
                    logger.LogInformation("Se marcaron {Count} rentas como excedidas.", vencidas.Count);
                    foreach (var renta in vencidas)
                        await _notificador.NotificarAsync(new MensajeTiempoReal("renta", renta.UsuarioId, new
                        {
                            rentaId = renta.Id, estado = renta.Estado.ToString(), renta.Fin
                        }), stoppingToken);
                }
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch (Exception ex) { logger.LogError(ex, "Error actualizando rentas vencidas."); }

            try { await timer.WaitForNextTickAsync(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
        }
    }
}
