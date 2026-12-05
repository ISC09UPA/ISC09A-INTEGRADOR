using System.Text.Json;
using LockerSmart.Application.Interfaces;
using StackExchange.Redis;

namespace LockerSmart.API.TiempoReal;

/// <summary>
/// Punto único de notificación del backend:
/// 1) WebSocket a las apps conectadas (en todas las instancias si hay Redis);
/// 2) push al celular para los cambios importantes (apertura, vencimiento, devolución).
/// </summary>
public sealed class NotificadorIntegral(
    CentralTiempoReal central, INotificadorPush push, DifusorRedis difusor, ILogger<NotificadorIntegral> logger)
    : INotificadorTiempoReal
{
    public async Task NotificarAsync(MensajeTiempoReal mensaje, CancellationToken cancellationToken = default)
    {
        if (difusor.Activo) await difusor.PublicarAsync(mensaje);
        else await central.NotificarAsync(mensaje, cancellationToken);

        if (mensaje.UsuarioId is { } usuarioId && TextoPush(mensaje) is { } aviso)
            _ = Task.Run(() => push.EnviarAsync(usuarioId, aviso.Titulo, aviso.Texto,
                new { tipo = mensaje.Tipo, datos = mensaje.Datos }), CancellationToken.None)
                .ContinueWith(t => logger.LogWarning(t.Exception, "Push fallido"), TaskContinuationOptions.OnlyOnFaulted);
    }

    /// <summary>Qué cambios merecen notificación push y con qué texto.</summary>
    public static (string Titulo, string Texto)? TextoPush(MensajeTiempoReal mensaje)
    {
        JsonElement datos;
        try { datos = JsonSerializer.SerializeToElement(mensaje.Datos, CentralTiempoReal.Json); }
        catch { return null; }
        var estado = datos.TryGetProperty("estado", out var e) && e.ValueKind == JsonValueKind.String ? e.GetString() : null;
        var locker = datos.TryGetProperty("lockerCodigo", out var l) && l.ValueKind == JsonValueKind.String ? l.GetString() : "tu locker";
        return (mensaje.Tipo, estado) switch
        {
            ("comando", "Ejecutado") => ("Locker abierto", $"{locker} se abrió. Recuerda cerrar la puerta."),
            ("comando", "Rechazado") => ("No se pudo abrir", $"{locker} rechazó la apertura. Revisa el detalle en la app."),
            ("comando", "Expirado") => ("El locker no respondió", "La apertura no se confirmó a tiempo. Inténtalo de nuevo."),
            ("renta", "PorVencer") => ("Tu renta vence pronto", "Quedan menos de 30 minutos. Puedes extenderla desde la app."),
            ("renta", "Excedida") => ("Tu renta venció", "Extiéndela desde la app para poder abrir el locker."),
            ("renta", "Finalizada") => ("Renta finalizada", "Gracias por usar LockerSmart."),
            _ => null
        };
    }
}

/// <summary>
/// Reparte los mensajes de tiempo real entre todas las instancias del backend usando Redis
/// (ConnectionStrings:Redis). Sin Redis queda inactivo y todo se entrega en la instancia local.
/// </summary>
public sealed class DifusorRedis(IConfiguration cfg, CentralTiempoReal central, ILogger<DifusorRedis> logger)
    : IHostedService, IDisposable
{
    private static readonly RedisChannel Canal = RedisChannel.Literal("lockersmart:tiempo-real");
    private ConnectionMultiplexer? _redis;

    public bool Activo => _redis is { IsConnected: true };

    private sealed record Sobre(string Tipo, int? UsuarioId, JsonElement Datos);

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        var cadena = cfg.GetConnectionString("Redis");
        if (string.IsNullOrWhiteSpace(cadena)) return;
        try
        {
            _redis = await ConnectionMultiplexer.ConnectAsync(cadena);
            await _redis.GetSubscriber().SubscribeAsync(Canal, async (_, valor) =>
            {
                try
                {
                    var sobre = JsonSerializer.Deserialize<Sobre>(valor.ToString(), CentralTiempoReal.Json);
                    if (sobre is not null)
                        await central.NotificarAsync(new MensajeTiempoReal(sobre.Tipo, sobre.UsuarioId, sobre.Datos));
                }
                catch (Exception ex) { logger.LogWarning(ex, "Mensaje de Redis inválido"); }
            });
            logger.LogInformation("Tiempo real distribuido con Redis activo.");
        }
        catch (Exception ex)
        {
            // Sin Redis la app sigue funcionando con una sola instancia.
            logger.LogError(ex, "No se pudo conectar a Redis; el tiempo real queda solo en esta instancia.");
            _redis = null;
        }
    }

    public async Task PublicarAsync(MensajeTiempoReal mensaje)
    {
        try
        {
            var json = JsonSerializer.Serialize(new
            {
                tipo = mensaje.Tipo, usuarioId = mensaje.UsuarioId, datos = mensaje.Datos
            }, CentralTiempoReal.Json);
            await _redis!.GetSubscriber().PublishAsync(Canal, json);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "Redis no disponible; entrega local.");
            await central.NotificarAsync(mensaje);
        }
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
    public void Dispose() => _redis?.Dispose();
}
