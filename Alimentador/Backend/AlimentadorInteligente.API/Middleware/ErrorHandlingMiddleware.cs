using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application;
using Azure;
using Azure.Messaging.ServiceBus;
using Microsoft.Data.SqlClient;

namespace AlimentadorInteligente.API.Middleware;

// Convierte las excepciones en { "error": "mensaje" }, que es lo que lee el front
public class ErrorHandlingMiddleware(RequestDelegate next, ILogger<ErrorHandlingMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await next(context);
        }
        catch (ServiceProblem ex) { await WriteAsync(context, ex.Status, ex.Message); }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested) { }
        catch (OperationCanceledException) { await WriteAsync(context, 504, "La consulta tardó demasiado. Intenta de nuevo."); }
        catch (SqlException) { await WriteAsync(context, 503, "No se pudo conectar con la base de datos. Revisa la configuración de Azure SQL."); }
        catch (Exception ex) when (ex is HttpRequestException or RequestFailedException or ServiceBusException)
        { await WriteAsync(context, 502, "No se pudo completar la operación en Azure. Revisa conexión, permisos y configuración."); }
        catch (AppException ex)
        {
            await WriteAsync(context, ex.StatusCode, ex.Message);
        }
        catch (Exception ex)
        {
            logger.LogError("Error {Type} en {Method} {Path}", ex.GetType().Name, context.Request.Method, context.Request.Path);
            await WriteAsync(context, StatusCodes.Status500InternalServerError, "Error del servidor");
        }
    }

    private static async Task WriteAsync(HttpContext context, int status, string message)
    {
        if (context.Response.HasStarted) return;
        context.Response.Clear();
        context.Response.StatusCode = status;
        await context.Response.WriteAsJsonAsync(new { error = message });
    }
}
