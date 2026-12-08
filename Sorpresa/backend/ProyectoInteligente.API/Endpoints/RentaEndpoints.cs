using System.Security.Claims;
using LockerSmart.Application.Interfaces;
using LockerSmart.Domain.Enums;
using LockerSmart.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;

namespace LockerSmart.API.Endpoints;

public record CrearRentaRequest(double PesoDeclaradoKg, int DuracionHoras);
public record ExtenderRentaRequest(int Horas);
public record FinalizarRentaRequest(string? Nota);

public static class RentaEndpoints
{
    private static readonly SemaphoreSlim CandadoIdempotencia = new(1, 1);

    private static bool IntentarEstado(string? texto, out RentaEstado? estado)
    {
        estado = null;
        if (string.IsNullOrWhiteSpace(texto)) return true;
        if (!Enum.TryParse<RentaEstado>(texto, true, out var e) || !Enum.IsDefined(e)) return false;
        estado = e;
        return true;
    }

    /// <summary>Traduce el resultado a HTTP y avisa por WebSocket (y push) del cambio.</summary>
    private static async Task<IResult> ResponderAsync(ResultadoRenta r, INotificadorTiempoReal notificador)
    {
        if (r.Renta is not { } renta)
            return r.Error switch
            {
                ErrorRenta.NoEncontrada => Results.NotFound(new { error = r.Mensaje, codigo = "renta_no_encontrada" }),
                ErrorRenta.Prohibida => Results.Json(new { error = r.Mensaje, codigo = "prohibido" }, statusCode: 403),
                ErrorRenta.Invalida => Results.BadRequest(new { error = r.Mensaje, codigo = "datos_invalidos" }),
                _ => Results.Conflict(new { error = r.Mensaje, codigo = "conflicto_renta" })
            };
        await notificador.NotificarAsync(new MensajeTiempoReal("renta", renta.UsuarioId, new
        {
            rentaId = renta.Id, estado = renta.Estado.ToString(), renta.LockerId, renta.Fin, renta.Costo
        }));
        await notificador.NotificarAsync(new MensajeTiempoReal("locker", null, new { lockerId = renta.LockerId }));
        return Results.Ok(renta);
    }

    public static void MapRentaEndpoints(this WebApplication app)
    {
        var g = app.MapGroup("/api/rentas").RequireAuthorization();

        // Precio vigente para que la app muestre el total antes de crear la renta.
        g.MapGet("/tarifa", (IConfiguration configuracion) => Results.Ok(new
        {
            tarifaPorHora = LockerSmart.Infrastructure.Services.RentaService.LeerTarifaPorHora(configuracion),
            moneda = "MXN"
        }));

        // Crear una renta para el usuario autenticado.
        // Si la app envía "Idempotency-Key" (p. ej. al reenviar una renta creada sin conexión),
        // un reintento con la misma clave devuelve la renta ya creada en lugar de duplicarla.
        g.MapPost("/", async (
            CrearRentaRequest request,
            ClaimsPrincipal principal,
            HttpRequest http,
            IRentaService service,
            IDistributedCache cache,
            INotificadorTiempoReal notificador) =>
        {
            var claim = principal.FindFirstValue(ClaimTypes.NameIdentifier);

            if (!int.TryParse(claim, out var usuarioId))
                return Results.Unauthorized();

            if (request.PesoDeclaradoKg <= 0 || request.DuracionHoras <= 0)
                return Results.BadRequest("El peso y la duración deben ser mayores a cero.");

            var clave = http.Headers["Idempotency-Key"].ToString().Trim();
            if (clave.Length > 100)
                return Results.BadRequest(new { error = "Idempotency-Key demasiado larga.", codigo = "idempotencia_invalida" });
            var llave = clave.Length > 0 ? $"renta:{usuarioId}:{clave}" : null;

            if (llave is not null) await CandadoIdempotencia.WaitAsync();
            try
            {
                // 1) Caché (memoria o Redis) para responder rápido; 2) base de datos como fuente
                // de verdad: la clave se guarda en la renta, así un reinicio no permite duplicar.
                if (llave is not null)
                {
                    var previa = int.TryParse(await cache.GetStringAsync(llave), out var rentaPrevia)
                        ? await service.ObtenerAsync(rentaPrevia)
                        : null;
                    previa ??= await service.ObtenerPorClaveAsync(usuarioId, clave);
                    if (previa is not null)
                    {
                        http.HttpContext.Response.Headers["Idempotent-Replayed"] = "true";
                        return Results.Ok(previa);
                    }
                }

                Renta? renta;
                try
                {
                    renta = await service.CrearAsync(
                        usuarioId,
                        request.PesoDeclaradoKg,
                        request.DuracionHoras,
                        llave is null ? null : clave);
                }
                catch (DbUpdateException) when (llave is not null)
                {
                    // Otra instancia creó la misma renta al mismo tiempo (índice único).
                    var existente = await service.ObtenerPorClaveAsync(usuarioId, clave);
                    if (existente is null) throw;
                    http.HttpContext.Response.Headers["Idempotent-Replayed"] = "true";
                    return Results.Ok(existente);
                }

                if (renta is null)
                    return Results.Conflict("No hay lockers disponibles con capacidad suficiente.");

                if (llave is not null)
                    await cache.SetStringAsync(llave, renta.Id.ToString(), new DistributedCacheEntryOptions
                    {
                        AbsoluteExpirationRelativeToNow = TimeSpan.FromHours(24)
                    });
                await notificador.NotificarAsync(new MensajeTiempoReal("renta", usuarioId, new
                {
                    rentaId = renta.Id, estado = renta.Estado.ToString(), renta.LockerId
                }));
                await notificador.NotificarAsync(new MensajeTiempoReal("locker", null, new { lockerId = renta.LockerId }));
                return Results.Created($"/api/rentas/{renta.Id}", renta);
            }
            finally
            {
                if (llave is not null) CandadoIdempotencia.Release();
            }
        });

        // Consultar las rentas del usuario autenticado (paginado opcional: ?pagina=&tamano=&estado=).
        // Devuelve un arreglo; el total va en la cabecera X-Total-Count.
        g.MapGet("/mis-rentas", async (
            ClaimsPrincipal principal, HttpResponse response, IRentaService service,
            int? pagina, int? tamano, string? estado) =>
        {
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var usuarioId))
                return Results.Unauthorized();
            if (!IntentarEstado(estado, out var filtro))
                return Results.BadRequest(new { error = "Estado de renta no válido.", codigo = "estado_invalido" });
            var r = await service.ListarAsync(usuarioId, filtro, false, pagina ?? 1, tamano ?? 100);
            response.Headers["X-Total-Count"] = r.Total.ToString();
            return Results.Ok(r.Rentas);
        });

        // Rentas activas y excedidas de todos los usuarios: solo administrador.
        g.MapGet("/activas", async (HttpResponse response, IRentaService service, int? pagina, int? tamano) =>
        {
            var r = await service.ListarAsync(null, null, true, pagina ?? 1, tamano ?? 100);
            response.Headers["X-Total-Count"] = r.Total.ToString();
            return Results.Ok(r.Rentas);
        })
        .RequireAuthorization(p => p.RequireRole("Administrador"));

        // Cancelar una renta que todavía no se usó (libera el locker).
        g.MapPost("/{id:int}/cancelar", async (
            int id, ClaimsPrincipal principal, IRentaService service, INotificadorTiempoReal notificador) =>
        {
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var usuarioId))
                return Results.Unauthorized();
            var r = await service.CancelarAsync(id, usuarioId, principal.IsInRole("Administrador"));
            return await ResponderAsync(r, notificador);
        });

        // Agregar horas a una renta activa o excedida (desbloquea la apertura si vuelve a estar vigente).
        g.MapPost("/{id:int}/extender", async (
            int id, ExtenderRentaRequest request, ClaimsPrincipal principal,
            IRentaService service, INotificadorTiempoReal notificador) =>
        {
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var usuarioId))
                return Results.Unauthorized();
            var r = await service.ExtenderAsync(id, usuarioId, principal.IsInRole("Administrador"), request.Horas);
            return await ResponderAsync(r, notificador);
        });

        // El administrador resuelve una renta (p. ej. excedida) tras revisar físicamente el locker.
        g.MapPost("/{id:int}/finalizar", async (
            int id, FinalizarRentaRequest? request, IRentaService service, INotificadorTiempoReal notificador) =>
            await ResponderAsync(await service.FinalizarPorAdministradorAsync(id, request?.Nota), notificador))
            .RequireAuthorization(p => p.RequireRole("Administrador"));

        // Actualizar rentas vencidas: solo administrador.
        g.MapPost("/actualizar-vencidas", async (IRentaService service) =>
        {
            var cantidad = await service.ActualizarVencidasAsync();
            return Results.Ok(new { actualizadas = cantidad });
        }).RequireAuthorization(p => p.RequireRole("Administrador"));

        // Consultar una renta: propietario o administrador.
        g.MapGet("/{id:int}", async (
            int id,
            ClaimsPrincipal principal,
            IRentaService service) =>
        {
            var claim = principal.FindFirstValue(ClaimTypes.NameIdentifier);

            if (!int.TryParse(claim, out var usuarioId))
                return Results.Unauthorized();

            var renta = await service.ObtenerAsync(id);

            if (renta is null)
                return Results.NotFound();

            if (renta.UsuarioId != usuarioId &&
                !principal.IsInRole("Administrador"))
                return Results.Forbid();

            return Results.Ok(renta);
        });

    }
}