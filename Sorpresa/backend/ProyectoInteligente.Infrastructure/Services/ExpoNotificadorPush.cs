using System.Net.Http.Headers;
using System.Net.Http.Json;
using LockerSmart.Application.Interfaces;
using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace LockerSmart.Infrastructure.Services;

/// <summary>
/// Notificaciones push mediante Expo Push (https://exp.host/--/api/v2/push/send).
/// Funciona con los tokens "ExponentPushToken[...]" que registra la app.
/// Opcional: ExpoPush:AccessToken si el proyecto de Expo exige token de acceso.
/// </summary>
public sealed class ExpoNotificadorPush(
    HttpClient http, IServiceScopeFactory scopeFactory, IConfiguration cfg, ILogger<ExpoNotificadorPush> logger)
    : INotificadorPush
{
    private const string Url = "https://exp.host/--/api/v2/push/send";

    public async Task EnviarAsync(int usuarioId, string titulo, string mensaje, object? datos = null, CancellationToken ct = default)
    {
        if (string.Equals(cfg["ExpoPush:Enabled"], "false", StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            string? token;
            await using (var scope = scopeFactory.CreateAsyncScope())
            {
                var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
                token = await db.Usuarios.Where(u => u.Id == usuarioId).Select(u => u.PushToken).FirstOrDefaultAsync(ct);
            }
            if (string.IsNullOrWhiteSpace(token) || !token.StartsWith("ExponentPushToken", StringComparison.Ordinal)) return;

            using var req = new HttpRequestMessage(HttpMethod.Post, Url)
            {
                Content = JsonContent.Create(new { to = token, title = titulo, body = mensaje, sound = "default", data = datos })
            };
            if (cfg["ExpoPush:AccessToken"] is { Length: > 0 } acceso)
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", acceso);
            using var limite = CancellationTokenSource.CreateLinkedTokenSource(ct);
            limite.CancelAfter(TimeSpan.FromSeconds(5));
            using var r = await http.SendAsync(req, limite.Token);
            if (!r.IsSuccessStatusCode)
                logger.LogWarning("Expo Push respondió {Estado}", (int)r.StatusCode);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "No se pudo enviar la notificación push al usuario {UsuarioId}", usuarioId);
        }
    }
}

/// <summary>Sin push (pruebas o ExpoPush deshabilitado).</summary>
public sealed class NotificadorPushNulo : INotificadorPush
{
    public Task EnviarAsync(int usuarioId, string titulo, string mensaje, object? datos = null, CancellationToken ct = default) =>
        Task.CompletedTask;
}
