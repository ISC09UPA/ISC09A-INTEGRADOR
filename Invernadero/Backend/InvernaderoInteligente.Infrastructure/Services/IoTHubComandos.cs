using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// App settings IoTHub__HostName, IoTHub__PolicyName (directiva con permiso "Service Connect",
/// por defecto "service"), IoTHub__Key (llave de esa directiva) e IoTHub__DeviceId.
/// </summary>
public sealed class IoTHubOpciones
{
    public string HostName { get; set; } = "iothub-invernadero-kevin.azure-devices.net";
    public string PolicyName { get; set; } = "service";
    public string? Key { get; set; }
    public string DeviceId { get; set; } = "rpi-invernadero-01";

    /// <summary>
    /// IoTHub__SegundosCacheEstado: cuánto se reutiliza la respuesta de "estado" entre teléfonos
    /// (0 = sin caché). Cualquier otro comando la descarta.
    /// </summary>
    public int SegundosCacheEstado { get; set; } = 30;
}

/// <summary>
/// Llama a un método directo de la Raspberry con la API REST de IoT Hub
/// (POST /twins/{deviceId}/methods). No usa SDK: firma un token SAS con la llave de la directiva.
/// La Raspberry contesta en el momento, así que la app sabe si el comando se aplicó.
/// </summary>
public sealed class IoTHubComandos(
    HttpClient http,
    IoTHubOpciones opciones,
    ILogger<IoTHubComandos> logger) : IComandosDispositivo
{
    private const string ApiVersion = "2021-04-12";

    public bool Configurado => !string.IsNullOrWhiteSpace(opciones.Key) && !string.IsNullOrWhiteSpace(opciones.HostName);

    public async Task<ResultadoComandoDto> EnviarAsync(ComandoDto comando, CancellationToken ct = default)
    {
        if (!Configurado)
            throw new DispositivoNoDisponibleException(
                "Los comandos no están configurados en el servidor (falta IoTHub__Key).");

        object datos = comando.Accion switch
        {
            "ventilador" or "lampara" => new { encender = comando.Encender },
            "modo_auto" => new { activo = comando.Activo ?? true },
            // humedadObjetivo solo si viene (riego por especie): sin él la Raspberry deja el de siempre
            "umbral" when comando.HumedadObjetivo is not null =>
                new { humedadMinima = comando.HumedadMinima, humedadObjetivo = comando.HumedadObjetivo },
            "umbral" => new { humedadMinima = comando.HumedadMinima },
            "regar" when comando.VolumenMl is not null => new { volumenMl = comando.VolumenMl },
            "ventilador_umbral" => new { encenderC = comando.EncenderC, apagarC = comando.ApagarC },
            "lampara_umbral" => new { encenderLux = comando.EncenderLux, apagarLux = comando.ApagarLux },
            _ => new { }
        };

        var cuerpo = JsonSerializer.Serialize(new
        {
            methodName = comando.Accion,
            responseTimeoutInSeconds = 10,
            connectTimeoutInSeconds = 3,
            payload = datos
        });

        var url = $"https://{opciones.HostName}/twins/{Uri.EscapeDataString(opciones.DeviceId)}/methods?api-version={ApiVersion}";
        using var solicitud = new HttpRequestMessage(HttpMethod.Post, url);
        solicitud.Headers.TryAddWithoutValidation("Authorization", CrearTokenSas());
        solicitud.Content = new StringContent(cuerpo, Encoding.UTF8);
        solicitud.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");

        HttpResponseMessage respuesta;
        try
        {
            respuesta = await http.SendAsync(solicitud, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            logger.LogError(ex, "No se pudo conectar con IoT Hub");
            throw new DispositivoNoDisponibleException("No se pudo conectar con IoT Hub. Intenta de nuevo.");
        }

        using (respuesta)
        {
            var texto = await respuesta.Content.ReadAsStringAsync(ct);
            if (!respuesta.IsSuccessStatusCode)
            {
                logger.LogWarning("IoT Hub respondió {Status} al comando {Accion}: {Cuerpo}",
                    (int)respuesta.StatusCode, comando.Accion, texto);
                throw new DispositivoNoDisponibleException(respuesta.StatusCode switch
                {
                    HttpStatusCode.NotFound => "La Raspberry no está conectada a IoT Hub en este momento.",
                    HttpStatusCode.GatewayTimeout => "La Raspberry no contestó a tiempo.",
                    HttpStatusCode.Unauthorized => "IoT Hub rechazó la llave (revisa IoTHub__Key e IoTHub__PolicyName).",
                    _ => $"IoT Hub respondió {(int)respuesta.StatusCode}."
                });
            }

            using var documento = JsonDocument.Parse(texto);
            var raiz = documento.RootElement;
            return new ResultadoComandoDto
            {
                Accion = comando.Accion,
                Status = raiz.TryGetProperty("status", out var status) ? status.GetInt32() : 200,
                Respuesta = raiz.TryGetProperty("payload", out var payload) ? payload.Clone() : null
            };
        }
    }

    /// <summary>Token SAS de servicio, válido 10 minutos.</summary>
    private string CrearTokenSas()
    {
        var recurso = Uri.EscapeDataString(opciones.HostName.ToLowerInvariant());
        var expira = DateTimeOffset.UtcNow.AddMinutes(10).ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
        using var hmac = new HMACSHA256(Convert.FromBase64String(opciones.Key!));
        var firma = Convert.ToBase64String(hmac.ComputeHash(Encoding.UTF8.GetBytes($"{recurso}\n{expira}")));
        return $"SharedAccessSignature sr={recurso}&sig={Uri.EscapeDataString(firma)}&se={expira}&skn={opciones.PolicyName}";
    }
}
