using System.Text.Json;
using System.Text.RegularExpressions;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace InvernaderoInteligente.API.Seguridad;

/// <summary>
/// Con el encabezado Idempotency-Key, la misma petición se hace una sola vez: si llega de nuevo (la cola sin conexión
/// de la app reintenta porque no le llegó la respuesta) se devuelve la respuesta guardada, sin repetir la operación.
/// Sin el encabezado, el endpoint funciona igual que siempre.
/// </summary>
[AttributeUsage(AttributeTargets.Method)]
public sealed class IdempotenteAttribute() : TypeFilterAttribute(typeof(FiltroIdempotencia));

public sealed partial class FiltroIdempotencia(
    InvernaderoDbContext db,
    TimeProvider tiempo,
    IOptions<JsonOptions> json,
    ILogger<FiltroIdempotencia> logger) : IAsyncActionFilter
{
    public const string Encabezado = "Idempotency-Key";
    public const string EncabezadoRepetida = "Idempotent-Replayed";

    /// <summary>Cuánto se recuerda una llave (lo que la app guarda la cola: 7 días).</summary>
    public static readonly TimeSpan Vigencia = TimeSpan.FromDays(7);

    /// <summary>Una reserva "en proceso" más vieja que esto se considera abandonada (la API se reinició a la mitad).</summary>
    public static readonly TimeSpan MaximoEnProceso = TimeSpan.FromMinutes(2);

    [GeneratedRegex("^[A-Za-z0-9-]{8,64}$")]
    private static partial Regex FormatoClave();

    public async Task OnActionExecutionAsync(ActionExecutingContext contexto, ActionExecutionDelegate siguiente)
    {
        var clave = contexto.HttpContext.Request.Headers[Encabezado].ToString();
        if (string.IsNullOrEmpty(clave))
        {
            await siguiente();
            return;
        }
        if (!FormatoClave().IsMatch(clave))
        {
            contexto.Result = Problema(StatusCodes.Status400BadRequest,
                $"{Encabezado} inválida: de 8 a 64 letras, números o guiones.");
            return;
        }
        if (!int.TryParse(contexto.HttpContext.User.FindFirst("sub")?.Value, out var usuarioId))
        {
            await siguiente(); // endpoint sin sesión: no aplica
            return;
        }

        var ct = contexto.HttpContext.RequestAborted;
        var ahora = tiempo.GetUtcNow().UtcDateTime;
        var ruta = $"{contexto.HttpContext.Request.Method} {contexto.HttpContext.Request.Path}";
        if (ruta.Length > 120)
            ruta = ruta[..120];

        await db.SolicitudesIdempotentes.Where(s => s.Fecha < ahora - Vigencia).ExecuteDeleteAsync(ct);

        var previa = await db.SolicitudesIdempotentes.AsNoTracking()
            .FirstOrDefaultAsync(s => s.UsuarioId == usuarioId && s.Clave == clave, ct);
        if (previa is not null)
        {
            if (previa.Ruta != ruta)
            {
                contexto.Result = Problema(StatusCodes.Status422UnprocessableEntity,
                    $"Esa {Encabezado} ya se usó en otra operación.");
                return;
            }
            if (previa.Status != 0)
            {
                contexto.HttpContext.Response.Headers[EncabezadoRepetida] = "true";
                contexto.Result = new ContentResult
                {
                    StatusCode = previa.Status,
                    Content = previa.Cuerpo,
                    ContentType = previa.ContentType
                };
                return;
            }
            if (ahora - previa.Fecha < MaximoEnProceso)
            {
                contexto.Result = Problema(StatusCodes.Status409Conflict,
                    "Esa solicitud todavía se está procesando. Intenta de nuevo en un momento.");
                return;
            }
            await Liberar(usuarioId, clave); // reserva abandonada
        }

        // Se reserva la llave antes de la operación: dos envíos simultáneos no pueden hacerla los dos
        db.SolicitudesIdempotentes.Add(new SolicitudIdempotente
        {
            UsuarioId = usuarioId, Clave = clave, Ruta = ruta, Status = 0, Fecha = ahora
        });
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ErroresBd.EsDuplicado(ex))
        {
            db.ChangeTracker.Clear();
            contexto.Result = Problema(StatusCodes.Status409Conflict,
                "Esa solicitud todavía se está procesando. Intenta de nuevo en un momento.");
            return;
        }
        db.ChangeTracker.Clear();

        var ejecutada = await siguiente();

        if (ejecutada.Exception is null && ejecutada.Result is ObjectResult { Value: var valor } resultado &&
            (resultado.StatusCode ?? StatusCodes.Status200OK) is >= 200 and < 300)
        {
            var status = resultado.StatusCode ?? StatusCodes.Status200OK;
            var cuerpo = JsonSerializer.Serialize(valor, json.Value.JsonSerializerOptions);
            await db.SolicitudesIdempotentes
                .Where(s => s.UsuarioId == usuarioId && s.Clave == clave)
                .ExecuteUpdateAsync(s => s
                    .SetProperty(x => x.Status, status)
                    .SetProperty(x => x.Cuerpo, cuerpo)
                    .SetProperty(x => x.ContentType, "application/json; charset=utf-8"), CancellationToken.None);
        }
        else
        {
            // Falló (o no se puede repetir la respuesta): la llave queda libre para reintentar
            await Liberar(usuarioId, clave);
            logger.LogDebug("Idempotency-Key {Clave} liberada: la operación no terminó bien", clave);
        }
    }

    private Task<int> Liberar(int usuarioId, string clave) =>
        db.SolicitudesIdempotentes.Where(s => s.UsuarioId == usuarioId && s.Clave == clave)
            .ExecuteDeleteAsync(CancellationToken.None);

    private static ObjectResult Problema(int status, string titulo) =>
        new(new ProblemDetails { Status = status, Title = titulo }) { StatusCode = status };
}
