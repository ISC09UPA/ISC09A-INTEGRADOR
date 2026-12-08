using System.Data.Common;
using System.Text.Json;
using Azure.Messaging.ServiceBus;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.EntityFrameworkCore;

namespace LockerSmart.API.Infraestructura;

/// <summary>
/// Convierte cualquier excepción no controlada en una respuesta JSON uniforme
/// <c>{ error, codigo, traceId, reintentable }</c> que la app sabe mostrar.
/// Nunca expone detalles internos (cadenas de conexión, trazas) al cliente.
/// </summary>
public sealed class ManejadorErrores(ILogger<ManejadorErrores> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception exception, CancellationToken ct)
    {
        // El cliente cerró la conexión: no hay a quién responder.
        if (exception is OperationCanceledException && http.RequestAborted.IsCancellationRequested)
            return true;

        var (estado, codigo, mensaje, reintentable) = Clasificar(exception);
        if (estado >= 500)
            logger.LogError(exception, "Error {Codigo} en {Metodo} {Ruta}", codigo, http.Request.Method, http.Request.Path);
        else
            logger.LogWarning("Solicitud inválida {Codigo} en {Metodo} {Ruta}: {Mensaje}",
                codigo, http.Request.Method, http.Request.Path, exception.Message);

        if (http.Response.HasStarted) return true;
        http.Response.Clear();
        http.Response.StatusCode = estado;
        if (reintentable) http.Response.Headers.RetryAfter = "2";
        await http.Response.WriteAsJsonAsync(new
        {
            error = mensaje, codigo, traceId = http.TraceIdentifier, reintentable
        }, ct);
        return true;
    }

    public static (int Estado, string Codigo, string Mensaje, bool Reintentable) Clasificar(Exception ex) => ex switch
    {
        BadHttpRequestException b => (b.StatusCode is >= 400 and < 500 ? b.StatusCode : 400, "solicitud_invalida",
            "La solicitud no tiene el formato esperado.", false),
        JsonException => (400, "json_invalido", "El cuerpo de la solicitud no es JSON válido.", false),
        DbUpdateConcurrencyException => (409, "conflicto_concurrencia",
            "Otro proceso modificó el registro. Vuelve a cargar e inténtalo de nuevo.", true),
        ServiceBusException => (503, "dispositivo_no_disponible",
            "No se pudo comunicar con el locker en este momento. Inténtalo en unos segundos.", true),
        DbException or DbUpdateException => (503, "base_datos_no_disponible",
            "El servicio de datos no está disponible. Inténtalo en unos segundos.", true),
        TimeoutException or TaskCanceledException or OperationCanceledException => (504, "tiempo_agotado",
            "El servidor tardó demasiado en responder. Inténtalo de nuevo.", true),
        HttpRequestException => (502, "servicio_externo_no_disponible",
            "Un servicio externo no respondió. Inténtalo en unos segundos.", true),
        _ when ex.InnerException is { } interna &&
               Clasificar(interna) is { Estado: not 500 } c => c,
        _ => (500, "error_interno", "Ocurrió un error inesperado en el servidor.", false)
    };
}
