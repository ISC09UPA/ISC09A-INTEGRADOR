using InvernaderoInteligente.Application.Seguridad;
using InvernaderoInteligente.Application.Exceptions;
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Middleware;

/// <summary>
/// Manejo de errores global: convierte las excepciones en respuestas ProblemDetails.
/// RegistroDuplicadoException → 409 Conflict; cualquier otra → 500 sin exponer detalles internos.
/// </summary>
public class ManejadorErrores(IProblemDetailsService problemDetails, ILogger<ManejadorErrores> logger) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext http, Exception ex, CancellationToken ct)
    {
        var (status, titulo) = ex switch
        {
            RegistroDuplicadoException => (StatusCodes.Status409Conflict, "Registro duplicado"),
            ImagenInvalidaException => (StatusCodes.Status400BadRequest, "Imagen no válida"),
            AudioInvalidoException => (StatusCodes.Status400BadRequest, "Audio no válido"),
            OperacionNoPermitidaException => (StatusCodes.Status409Conflict, "Operación no permitida"),
            CorreoNoVerificadoException => (StatusCodes.Status403Forbidden, "Verifica tu correo"),
            CodigoVerificacionException => (StatusCodes.Status400BadRequest, "Código no válido"),
            ContrasenaIncorrectaException => (StatusCodes.Status400BadRequest, "Contraseña incorrecta"),
            EsperaReenvioException => (StatusCodes.Status429TooManyRequests, "Espera para pedir otro código"),
            CorreoNoDisponibleException => (StatusCodes.Status503ServiceUnavailable, "Correo no disponible"),
            ServicioIaNoDisponibleException => (StatusCodes.Status503ServiceUnavailable, "Servicio de IA no disponible"),
            DispositivoNoDisponibleException => (StatusCodes.Status503ServiceUnavailable, "Raspberry no disponible"),
            AlmacenFotosNoDisponibleException => (StatusCodes.Status503ServiceUnavailable, "Almacenamiento de fotos no disponible"),
            ComandoSinPermisoException => (StatusCodes.Status403Forbidden, "Sin permiso"),
            LimiteRiegosException => (StatusCodes.Status429TooManyRequests, "Límite de riegos manuales"),
            LimiteFotosException => (StatusCodes.Status429TooManyRequests, "Límite de fotos"),
            LimiteRiegosDiaException => (StatusCodes.Status409Conflict, "Límite de riegos manuales del día"),
            ParoEmergenciaActivoException => (StatusCodes.Status409Conflict, "Paro de emergencia activo"),
            DatosInsuficientesException => (StatusCodes.Status422UnprocessableEntity, "Datos insuficientes"),
            // Kestrel: cuerpo de más de 1 MB (413) u otra petición mal formada; antes salía como 500
            BadHttpRequestException { StatusCode: StatusCodes.Status413PayloadTooLarge } =>
                (StatusCodes.Status413PayloadTooLarge, "Solicitud demasiado grande"),
            BadHttpRequestException mala => (mala.StatusCode, "Solicitud no válida"),
            _ => (StatusCodes.Status500InternalServerError, "Error interno del servidor")
        };

        if (status == StatusCodes.Status500InternalServerError)
            logger.LogError(ex, "Error no controlado en {Metodo} {Ruta}", http.Request.Method, http.Request.Path);
        else
            logger.LogInformation("{Titulo} en {Ruta}: {Detalle}", titulo, http.Request.Path, Privacidad.Limpiar(ex.Message));

        http.Response.StatusCode = status;
        if (ex is EsperaReenvioException espera)
            http.Response.Headers.RetryAfter = espera.Segundos.ToString();
        if (ex is LimiteComandoException limite)
            http.Response.Headers.RetryAfter = limite.Segundos.ToString();

        return await problemDetails.TryWriteAsync(new ProblemDetailsContext
        {
            HttpContext = http,
            Exception = ex,
            ProblemDetails = ConExtensiones(new ProblemDetails
            {
                Status = status,
                Title = titulo,
                Detail = status == StatusCodes.Status500InternalServerError
                    ? "Ocurrió un error inesperado. Revisa los logs del servidor."
                    : ex.Message
            }, ex)
        });
    }

    /// <summary>Datos extra para la app: a qué correo verificar y cuántos segundos esperar.</summary>
    private static ProblemDetails ConExtensiones(ProblemDetails problema, Exception ex)
    {
        if (ex is CorreoNoVerificadoException noVerificado)
        {
            problema.Extensions["codigo"] = "correo_no_verificado";
            problema.Extensions["email"] = noVerificado.Email;
        }
        else if (ex is EsperaReenvioException espera)
        {
            problema.Extensions["reenviarEnSegundos"] = espera.Segundos;
        }
        if (ex is ComandoRechazadoException rechazado)
            problema.Extensions["codigo"] = rechazado.Codigo;
        if (ex is LimiteComandoException limiteComando)
            problema.Extensions["esperaSegundos"] = limiteComando.Segundos;
        return problema;
    }
}
