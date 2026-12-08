using System.Security.Claims;
using LockerSmart.Application.DTOs;
using LockerSmart.Application.Interfaces;
using LockerSmart.Domain.Enums;
using LockerSmart.Domain.Entities;
using LockerSmart.Infrastructure.Data;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;

namespace LockerSmart.API.Endpoints;

public static class DeviceEndpoints
{
    public static void MapDeviceEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/dispositivos").RequireAuthorization();
        group.MapPost("/rentas/{rentaId:int}/abrir", async (
            int rentaId, ClaimsPrincipal principal, AppDbContext db, IDeviceMessagingService messaging,
            INotificadorTiempoReal notificador, CancellationToken ct) =>
        {
            // La apertura física exige un token obtenido mediante reconocimiento facial.
            if (principal.FindFirstValue("face_verified") != "true") return Results.Forbid();
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
                return Results.Unauthorized();

            var renta = await db.Rentas.FirstOrDefaultAsync(r => r.Id == rentaId, ct);
            if (renta is null) return Results.NotFound(new { error = "No existe la renta." });
            if (renta.UsuarioId != userId && !principal.IsInRole("Administrador")) return Results.Forbid();
            if (renta.Estado == RentaEstado.Excedida)
                return Results.Conflict(new
                {
                    error = "La renta está excedida. La apertura del locker está bloqueada hasta que un administrador resuelva la situación."
                });
            if (renta.Estado != RentaEstado.Activa)
                return Results.Conflict(new { error = "La renta no está activa." });

            var locker = await db.Lockers.FirstOrDefaultAsync(l => l.Id == renta.LockerId, ct);
            if (locker is null) return Results.NotFound(new { error = "No existe el locker asignado." });
            if (locker.Estado == LockerEstado.Mantenimiento)
                return Results.Conflict(new { error = "El locker está en mantenimiento y no puede abrirse." });
            // Nota: no se bloquea por PuertaCerrada reportada porque el sensor de puerta puede ser no confiable.
            // El agente en la Pi decide en el momento (y siempre pulsa el rele).

            var comandoActivo = await db.ComandosDispositivo.AsNoTracking()
                .Where(x => x.RentaId == renta.Id &&
                            (x.Estado == ComandoEstado.Pendiente || x.Estado == ComandoEstado.Enviado))
                .OrderByDescending(x => x.CreadoUtc)
                .ThenByDescending(x => x.Id)
                .FirstOrDefaultAsync(ct);
            if (comandoActivo is not null)
                return RespuestaComandoExistente(comandoActivo);

            var commandId = Guid.NewGuid().ToString("N");
            var now = DateTime.UtcNow;
            var command = new DeviceCommandMessage(
                commandId, "Abrir", locker.Codigo, renta.Id, userId,
                now, "Acceso autorizado mediante reconocimiento facial");
            var record = new ComandoDispositivo
            {
                CommandId = commandId, LockerCodigo = locker.Codigo, RentaId = renta.Id,
                UsuarioId = userId, Accion = command.Accion, Estado = ComandoEstado.Pendiente,
                Motivo = command.Motivo, CreadoUtc = now
            };
            db.ComandosDispositivo.Add(record);
            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException ex) when (EsConflictoDeComandoActivo(ex))
            {
                db.Entry(record).State = EntityState.Detached;
                comandoActivo = await db.ComandosDispositivo.AsNoTracking()
                    .Where(x => x.RentaId == renta.Id &&
                                (x.Estado == ComandoEstado.Pendiente || x.Estado == ComandoEstado.Enviado))
                    .OrderByDescending(x => x.CreadoUtc)
                    .ThenByDescending(x => x.Id)
                    .FirstOrDefaultAsync(ct);
                if (comandoActivo is not null)
                    return RespuestaComandoExistente(comandoActivo);
                throw;
            }

            try
            {
                await messaging.EnviarComandoAsync(command, ct);
                record.Estado = ComandoEstado.Enviado;
                record.ActualizadoUtc = DateTime.UtcNow;
                await db.SaveChangesAsync(ct);
            }
            catch (Exception ex)
            {
                record.Estado = ComandoEstado.ErrorEnvio;
                record.RespuestaDispositivo = ex.Message.Length > 1000 ? ex.Message[..1000] : ex.Message;
                record.ActualizadoUtc = DateTime.UtcNow;
                await db.SaveChangesAsync(CancellationToken.None);
                await notificador.NotificarAsync(new MensajeTiempoReal("comando", userId, new
                {
                    commandId, rentaId = renta.Id, lockerCodigo = locker.Codigo,
                    estado = record.Estado.ToString(), respuestaDispositivo = "No se pudo enviar el comando al locker.",
                    actualizadoUtc = record.ActualizadoUtc
                }), CancellationToken.None);
                throw;
            }
            await notificador.NotificarAsync(new MensajeTiempoReal("comando", userId, new
            {
                commandId, rentaId = renta.Id, lockerCodigo = locker.Codigo,
                estado = record.Estado.ToString(), actualizadoUtc = record.ActualizadoUtc
            }), CancellationToken.None);
            return Results.Accepted($"/api/dispositivos/comandos/{commandId}", new
            {
                commandId, locker = locker.Codigo, status = "Enviado",
                message = "El envío no confirma que la Raspberry Pi haya ejecutado la apertura."
            });
        });

        group.MapGet("/rentas/{rentaId:int}/comandos", async (
            int rentaId, ClaimsPrincipal principal, AppDbContext db, int? cantidad, CancellationToken ct) =>
        {
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
                return Results.Unauthorized();

            var renta = await db.Rentas.AsNoTracking()
                .FirstOrDefaultAsync(r => r.Id == rentaId, ct);
            if (renta is null) return Results.NotFound(new { error = "No existe la renta." });
            if (renta.UsuarioId != userId && !principal.IsInRole("Administrador"))
                return Results.Forbid();

            var take = Math.Clamp(cantidad ?? 5, 1, 20);
            var commands = await db.ComandosDispositivo.AsNoTracking()
                .Where(x => x.RentaId == rentaId)
                .OrderByDescending(x => x.CreadoUtc)
                .ThenByDescending(x => x.Id)
                .Take(take)
                .Select(x => new
                {
                    x.CommandId, x.LockerCodigo, x.RentaId, x.Accion,
                    estado = x.Estado.ToString(), x.Motivo,
                    x.RespuestaDispositivo, x.CreadoUtc, x.ActualizadoUtc
                })
                .ToListAsync(ct);
            return Results.Ok(commands);
        });

        group.MapGet("/comandos/{commandId}", async (
            string commandId, ClaimsPrincipal principal, AppDbContext db, CancellationToken ct) =>
        {
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var userId))
                return Results.Unauthorized();
            var command = await db.ComandosDispositivo.AsNoTracking()
                .FirstOrDefaultAsync(x => x.CommandId == commandId, ct);
            if (command is null) return Results.NotFound();
            if (command.UsuarioId != userId && !principal.IsInRole("Administrador"))
                return Results.Forbid();
            return Results.Ok(new
            {
                command.CommandId, command.LockerCodigo, command.RentaId, command.Accion,
                estado = command.Estado.ToString(), command.Motivo,
                command.RespuestaDispositivo, command.CreadoUtc, command.ActualizadoUtc
            });
        });

        group.MapGet("/comandos", async (ClaimsPrincipal principal, AppDbContext db,
            int? cantidad, CancellationToken ct) =>
        {
            if (!principal.IsInRole("Administrador")) return Results.Forbid();
            var take = Math.Clamp(cantidad ?? 50, 1, 200);
            var commands = await db.ComandosDispositivo.AsNoTracking()
                .OrderByDescending(x => x.CreadoUtc).Take(take)
                .Select(x => new { x.CommandId, x.LockerCodigo, x.RentaId, x.UsuarioId,
                    x.Accion, estado = x.Estado.ToString(), x.Motivo,
                    x.RespuestaDispositivo, x.CreadoUtc, x.ActualizadoUtc })
                .ToListAsync(ct);
            return Results.Ok(commands);
        });

        group.MapGet("/eventos", async (ClaimsPrincipal principal, AppDbContext db,
            int? cantidad, CancellationToken ct) =>
        {
            if (!principal.IsInRole("Administrador")) return Results.Forbid();
            var take = Math.Clamp(cantidad ?? 50, 1, 200);
            var events = await db.EventosDispositivo.AsNoTracking()
                .OrderByDescending(x => x.RecibidoUtc).Take(take)
                .Select(x => new { x.EventId, x.LockerCodigo, x.Tipo, x.RecibidoUtc, x.PayloadJson })
                .ToListAsync(ct);
            return Results.Ok(events);
        });
    }

    private static IResult RespuestaComandoExistente(ComandoDispositivo comando) =>
        Results.Accepted($"/api/dispositivos/comandos/{comando.CommandId}", new
        {
            commandId = comando.CommandId,
            locker = comando.LockerCodigo,
            status = comando.Estado.ToString(),
            message = "El env\u00edo no confirma que la Raspberry Pi haya ejecutado la apertura."
        });

    // --- Captura de rostro con la camara de la Raspberry (opcion 1) ---
    public static void MapDeviceCaptureEndpoints(this WebApplication app)
    {
        // Endpoint que la Pi llama para subir la foto capturada (sin auth de usuario; lo protege el commandId opaco)
        app.MapPost("/api/dispositivos/capturas/{commandId}/rostro", async (
            string commandId,
            HttpRequest request,
            IAuthService authService,
            Microsoft.Extensions.Caching.Memory.IMemoryCache cache,
            CancellationToken ct) =>
        {
            if (!request.HasFormContentType)
            {
                Guardar(cache, commandId, new CapturaRostroEstadoResponse(commandId, "Error", null, "Se esperaba multipart/form-data."));
                return Results.BadRequest(new { error = "Se esperaba multipart/form-data." });
            }
            var form = await request.ReadFormAsync(ct);

            // El agente puede reportar un fallo de captura (ej. camara no disponible).
            var errorReportado = form["error"].ToString();
            if (!string.IsNullOrWhiteSpace(errorReportado))
            {
                Guardar(cache, commandId, new CapturaRostroEstadoResponse(commandId, "Error", null, errorReportado));
                return Results.Ok(new { ok = false, error = errorReportado });
            }

            var archivo = form.Files.GetFile("Foto");
            if (archivo is null || archivo.Length == 0)
            {
                Guardar(cache, commandId, new CapturaRostroEstadoResponse(commandId, "Error", null, "No se recibio la foto."));
                return Results.BadRequest(new { error = "No se recibio la foto." });
            }
            await using var ms = new MemoryStream();
            await archivo.CopyToAsync(ms, ct);
            var bytes = ms.ToArray();
            var result = await authService.LoginConRostroAsync(bytes, ct);
            if (result.Respuesta is not null)
            {
                Guardar(cache, commandId, new CapturaRostroEstadoResponse(commandId, "Completado", result.Respuesta, null));
                return Results.Ok(new { ok = true });
            }
            Guardar(cache, commandId, new CapturaRostroEstadoResponse(commandId, "Error", null, result.Error ?? "No se reconocio el rostro."));
            return Results.Ok(new { ok = false, error = result.Error });
        }).DisableAntiforgery();

        // Anonimos (se usan desde la pantalla de login, sin sesion) + rate limit
        var capture = app.MapGroup("/api/dispositivos").RequireRateLimiting("auth");

        capture.MapPost("/lockers/{codigo}/capturar-rostro", async (
            string codigo,
            AppDbContext db,
            IDeviceMessagingService messaging,
            Microsoft.Extensions.Caching.Memory.IMemoryCache cache,
            IConfiguration cfg,
            CancellationToken ct) =>
        {
            var locker = await db.Lockers.AsNoTracking().FirstOrDefaultAsync(l => l.Codigo == codigo, ct);
            if (locker is null) return Results.NotFound(new { error = "No existe el locker." });

            var commandId = Guid.NewGuid().ToString("N");
            var baseUrl = (cfg["Dispositivos:PublicBaseUrl"] ?? "").Trim().TrimEnd('/');
            if (string.IsNullOrWhiteSpace(baseUrl))
                baseUrl = "http://192.168.137.1:5106";
            var uploadUrl = $"{baseUrl}/api/dispositivos/capturas/{commandId}/rostro";
            var now = DateTime.UtcNow;
            var command = new DeviceCommandMessage(
                commandId, "CapturarRostro", locker.Codigo, null, 0,
                now, "Login facial usando camara del locker",
                new Dictionary<string, string> { ["uploadUrl"] = uploadUrl });

            Guardar(cache, commandId, new CapturaRostroEstadoResponse(commandId, "Pendiente", null, null));
            await messaging.EnviarComandoAsync(command, ct);
            return Results.Accepted($"/api/dispositivos/capturas/{commandId}", new { commandId, estado = "Pendiente" });
        });

        capture.MapGet("/capturas/{commandId}", (
            string commandId,
            Microsoft.Extensions.Caching.Memory.IMemoryCache cache) =>
        {
            if (cache.TryGetValue(CacheKey(commandId), out var raw) && raw is CapturaRostroEstadoResponse estado)
                return Results.Ok(estado);
            return Results.NotFound(new { error = "Captura no encontrada o expirada." });
        });

        static string CacheKey(string commandId) => $"captura-rostro:{commandId}";
        static void Guardar(Microsoft.Extensions.Caching.Memory.IMemoryCache cache, string commandId, CapturaRostroEstadoResponse estado)
        {
            var options = new Microsoft.Extensions.Caching.Memory.MemoryCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = TimeSpan.FromMinutes(5)
            };
            Microsoft.Extensions.Caching.Memory.CacheExtensions.Set(cache, CacheKey(commandId), estado, options);
        }
    }


    private static bool EsConflictoDeComandoActivo(DbUpdateException exception)
    {
        for (Exception? actual = exception; actual is not null; actual = actual.InnerException)
        {
            if (actual is SqlException sql &&
                sql.Number is 2601 or 2627 &&
                sql.Message.Contains("IX_ComandosDispositivo_RentaId_Activo",
                    StringComparison.OrdinalIgnoreCase))
                return true;
        }
        return false;
    }
}
