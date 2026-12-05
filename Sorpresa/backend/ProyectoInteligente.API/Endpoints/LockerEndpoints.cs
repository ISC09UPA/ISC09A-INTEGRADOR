using System.Text.Json;
using LockerSmart.Application.Interfaces;
using LockerSmart.Domain.Entities;
using LockerSmart.Domain.Enums;

namespace LockerSmart.API.Endpoints;

public sealed class CambiarEstadoRequest
{
    public JsonElement Estado { get; set; }
}

public static class LockerEndpoints
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static void MapLockerEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api/lockers").RequireAuthorization();   // cualquiera con sesión puede leer

        g.MapGet("/", async (bool? disponibles, ILockerService s) =>
            Results.Ok(await s.ListarAsync(disponibles ?? false)));

        g.MapGet("/{id:int}", async (int id, ILockerService s) =>
            await s.ObtenerAsync(id) is { } l ? Results.Ok(l) : Results.NotFound());

        g.MapPost("/", async (Locker locker, ILockerService s) =>
        {
            var creado = await s.CrearAsync(locker);
            return Results.Created($"/api/lockers/{creado.Id}", creado);
        }).RequireAuthorization(p => p.RequireRole("Administrador"));

        // Acepta ?estado=... y también { "estado": "..." } para evitar que un cuerpo
        // JSON sin enlace deje el locker en el valor por defecto (Disponible).
        g.MapPut("/{id:int}/estado", async (
            int id,
            HttpRequest request,
            ILockerService s,
            INotificadorTiempoReal notificador,
            CancellationToken ct) =>
        {
            LockerEstado estado;
            var texto = request.Query["estado"].ToString();

            if (!string.IsNullOrWhiteSpace(texto))
            {
                if (!IntentarEstado(texto, out estado))
                    return Results.BadRequest(new { error = "Estado no válido." });
            }
            else
            {
                CambiarEstadoRequest? body;
                try
                {
                    body = await JsonSerializer.DeserializeAsync<CambiarEstadoRequest>(
                        request.Body, JsonOptions, ct);
                }
                catch (JsonException)
                {
                    return Results.BadRequest(new { error = "Estado no válido." });
                }

                var valor = body?.Estado.ValueKind switch
                {
                    JsonValueKind.String => body.Estado.GetString(),
                    JsonValueKind.Number => body.Estado.GetRawText(),
                    _ => null
                };

                if (!IntentarEstado(valor, out estado))
                    return Results.BadRequest(new { error = "Estado no válido." });
            }

            if (!await s.CambiarEstadoAsync(id, estado))
                return Results.NotFound();
            await notificador.NotificarAsync(new MensajeTiempoReal("locker", null, new
            {
                lockerId = id, estado = estado.ToString()
            }), ct);
            return Results.NoContent();
        }).RequireAuthorization(p => p.RequireRole("Administrador"));
    }

    private static bool IntentarEstado(string? texto, out LockerEstado estado)
    {
        estado = default;
        if (string.IsNullOrWhiteSpace(texto)) return false;

        if (int.TryParse(texto, out var numero) && Enum.IsDefined(typeof(LockerEstado), numero))
        {
            estado = (LockerEstado)numero;
            return true;
        }

        if (Enum.TryParse(texto, ignoreCase: true, out estado) &&
            Enum.IsDefined(typeof(LockerEstado), estado))
            return true;

        estado = default;
        return false;
    }
}