using System.Text;
using System.Text.Json;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>Opcional (pruebas): ExpoPush__Url.</summary>
public sealed class ExpoPushOpciones
{
    public string Url { get; set; } = "https://exp.host/--/api/v2/push/send";
}

/// <summary>Expo Push API. No necesita llave: Expo entrega a FCM con las credenciales subidas con "eas credentials".</summary>
public sealed class ExpoPushNotificador(
    HttpClient http,
    ExpoPushOpciones opciones,
    ILogger<ExpoPushNotificador> logger) : INotificadorPush
{
    private const int MaxPorPeticion = 100;

    public async Task<IReadOnlyList<string>> EnviarAsync(Alerta alerta, IReadOnlyList<string> tokens, CancellationToken ct = default)
    {
        var invalidos = new List<string>();
        foreach (var lote in tokens.Chunk(MaxPorPeticion))
        {
            var mensajes = lote.Select(token => new
            {
                to = token,
                title = alerta.Titulo,
                body = alerta.Mensaje,
                sound = "default",
                priority = alerta.Nivel == "info" ? "default" : "high",
                channelId = "alertas",
                data = new { alertaId = alerta.Id, tipo = alerta.Tipo }
            }).ToList();

            // Cuerpo con Content-Length (sin "chunked")
            using var contenido = new StringContent(JsonSerializer.Serialize(mensajes), Encoding.UTF8, "application/json");
            using var solicitud = new HttpRequestMessage(HttpMethod.Post, opciones.Url) { Content = contenido };
            solicitud.Headers.Accept.ParseAdd("application/json");
            using var respuesta = await http.SendAsync(solicitud, ct);
            var cuerpo = await respuesta.Content.ReadAsStringAsync(ct);
            if (!respuesta.IsSuccessStatusCode)
            {
                logger.LogWarning("Expo Push respondió {Status}: {Cuerpo}", (int)respuesta.StatusCode, cuerpo);
                throw new HttpRequestException($"Expo Push respondió {(int)respuesta.StatusCode}");
            }

            // data[i] corresponde a mensajes[i]
            using var documento = JsonDocument.Parse(cuerpo);
            if (!documento.RootElement.TryGetProperty("data", out var tickets) || tickets.ValueKind != JsonValueKind.Array)
                continue;
            var i = 0;
            foreach (var ticket in tickets.EnumerateArray())
            {
                if (ticket.TryGetProperty("status", out var status) && status.GetString() == "error")
                {
                    var error = ticket.TryGetProperty("details", out var d) && d.TryGetProperty("error", out var e)
                        ? e.GetString()
                        : null;
                    // Solo el código de error: el ticket completo puede traer el token del teléfono
                    logger.LogWarning("Push rechazado para un teléfono: {Error}", error ?? "desconocido");
                    if (error == "DeviceNotRegistered" && i < lote.Length)
                        invalidos.Add(lote[i]);
                }
                i++;
            }
        }
        return invalidos;
    }
}
