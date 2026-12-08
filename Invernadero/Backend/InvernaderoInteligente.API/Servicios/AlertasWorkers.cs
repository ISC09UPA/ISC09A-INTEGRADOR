using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.API.Servicios;

/// <summary>Saca alertas de la cola y las manda por push y correo (fuera de la petición HTTP).</summary>
public sealed class EnvioAlertasWorker(
    ColaAlertas cola,
    IServiceScopeFactory scopes,
    ILogger<EnvioAlertasWorker> logger) : BackgroundService
{
    /// <summary>ExpoPushTokens activos cuyo dueño sigue activo y con el correo verificado.</summary>
    public static Task<List<string>> TokensPushAsync(InvernaderoDbContext db, CancellationToken ct) =>
        db.DispositivosPush
            .Where(d => d.Activo && db.Usuarios.Any(u => u.Id == d.UsuarioId && u.Activo && u.EmailVerificado))
            .Select(d => d.Token)
            .ToListAsync(ct);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        await foreach (var id in cola.Lector.ReadAllAsync(ct))
        {
            try
            {
                await EnviarAsync(id, ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "No se pudo notificar la alerta {Id}", id);
            }
        }
    }

    private async Task EnviarAsync(int id, CancellationToken ct)
    {
        using var scope = scopes.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        var push = scope.ServiceProvider.GetRequiredService<INotificadorPush>();
        var correo = scope.ServiceProvider.GetRequiredService<INotificadorCorreo>();
        var usuarios = scope.ServiceProvider.GetRequiredService<IUsuarioService>();

        var alerta = await db.Alertas.FindAsync([id], ct);
        if (alerta is null)
            return;

        // Solo teléfonos de usuarios activos y verificados (los registrados antes de ligar el dueño ya no reciben)
        var tokens = await TokensPushAsync(db, ct);
        if (tokens.Count > 0)
        {
            try
            {
                var invalidos = await push.EnviarAsync(alerta, tokens, ct);
                alerta.PushEnviado = true;
                if (invalidos.Count > 0)
                    await db.DispositivosPush.Where(d => invalidos.Contains(d.Token))
                        .ExecuteUpdateAsync(s => s.SetProperty(d => d.Activo, false), ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Falló el push de la alerta {Id}", id);
            }
        }

        // Correo solo para lo importante (no para "riego realizado")
        if (alerta.Nivel != "info" && correo.Configurado)
        {
            try
            {
                // Usuarios activos con RecibirAlertas + AcsEmail__Destinatarios (si hay)
                var correosUsuarios = await usuarios.ObtenerCorreosParaAlertasAsync(ct);
                var enviados = await correo.EnviarAsync(alerta, correosUsuarios, ct);
                alerta.CorreoEnviado = enviados > 0;
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Falló el correo de la alerta {Id}", id);
            }
        }

        await db.SaveChangesAsync(ct);
    }
}

/// <summary>Cada minuto revisa si la Raspberry dejó de mandar datos (requiere "Always On" en App Service).</summary>
public sealed class RevisionSinDatosWorker(
    IServiceScopeFactory scopes,
    ILogger<RevisionSinDatosWorker> logger) : BackgroundService
{
    private static readonly TimeSpan Periodo = TimeSpan.FromMinutes(1);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var temporizador = new PeriodicTimer(Periodo);
        while (await temporizador.WaitForNextTickAsync(ct))
        {
            try
            {
                using var scope = scopes.CreateScope();
                await scope.ServiceProvider.GetRequiredService<IAlertaService>().RevisarSinDatosAsync(ct);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Falló la revisión de 'Raspberry sin datos'");
            }
        }
    }
}

/// <summary>Borra las cuentas del registro público que no verificaron su correo en 24 h (al arrancar y cada hora).</summary>
public sealed class LimpiezaCuentasSinVerificarWorker(
    IServiceScopeFactory scopes,
    ILogger<LimpiezaCuentasSinVerificarWorker> logger) : BackgroundService
{
    private static readonly TimeSpan Intervalo = TimeSpan.FromHours(1);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var reloj = new PeriodicTimer(Intervalo);
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                var borradas = await scope.ServiceProvider.GetRequiredService<IRegistroService>().BorrarSinVerificarAsync(ct);
                if (borradas > 0)
                    logger.LogInformation("Se borraron {Cantidad} cuentas sin verificar (más de 24 h)", borradas);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "No se pudieron borrar las cuentas sin verificar");
            }
        } while (await reloj.WaitForNextTickAsync(ct));
    }
}

/// <summary>Borra las fotos de más de Fotos__DiasRetencion días (Blob y base): al arrancar y una vez al día.</summary>
public sealed class LimpiezaFotosWorker(
    IServiceScopeFactory scopes,
    ILogger<LimpiezaFotosWorker> logger) : BackgroundService
{
    private static readonly TimeSpan Intervalo = TimeSpan.FromDays(1);

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        using var reloj = new PeriodicTimer(Intervalo);
        do
        {
            try
            {
                using var scope = scopes.CreateScope();
                var r = await scope.ServiceProvider.GetRequiredService<LimpiezaFotosService>().LimpiarAsync(ct);
                if (r.Archivos + r.FotosCamara + r.DiagnosticosSinFoto > 0)
                    logger.LogInformation("Limpieza de fotos: {Archivos} archivos, {Fotos} fotos de la cámara y " +
                                          "{Diagnosticos} diagnósticos sin foto", r.Archivos, r.FotosCamara, r.DiagnosticosSinFoto);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "No se pudieron borrar las fotos viejas");
            }
        } while (await reloj.WaitForNextTickAsync(ct));
    }
}
