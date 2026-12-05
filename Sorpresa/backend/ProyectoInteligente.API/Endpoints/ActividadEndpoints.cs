using System.Security.Claims;
using LockerSmart.Domain.Enums;
using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace LockerSmart.API.Endpoints;

/// <summary>Elemento del historial que muestra la pantalla "Actividad" de la app.</summary>
public sealed record ActividadItem(
    string Id, string Tipo, string Titulo, string Detalle, DateTime FechaUtc,
    int? RentaId, string? LockerCodigo, string Nivel);

public static class ActividadEndpoints
{
    /// <summary>
    /// GET /api/actividad?cantidad=50[&amp;todos=true]: historial real del usuario (rentas,
    /// aperturas y eventos físicos de sus lockers mientras los tuvo rentados).
    /// El administrador puede pedir <c>todos=true</c> para ver todo el sistema.
    /// </summary>
    public static void MapActividadEndpoints(this WebApplication app)
    {
        app.MapGet("/api/actividad", async (
            ClaimsPrincipal principal, AppDbContext db, int? cantidad, bool? todos, CancellationToken ct) =>
        {
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var usuarioId))
                return Results.Unauthorized();
            var global = todos == true && principal.IsInRole("Administrador");
            var take = Math.Clamp(cantidad ?? 50, 1, 200);
            var ahora = DateTime.UtcNow;
            var items = new List<ActividadItem>();

            var codigos = await db.Lockers.AsNoTracking().ToDictionaryAsync(l => l.Id, l => l.Codigo, ct);

            var rentas = await db.Rentas.AsNoTracking()
                .Where(r => global || r.UsuarioId == usuarioId)
                .OrderByDescending(r => r.Inicio).Take(take).ToListAsync(ct);
            foreach (var r in rentas)
            {
                var codigo = codigos.GetValueOrDefault(r.LockerId);
                items.Add(new($"renta-{r.Id}-inicio", "renta", "Renta creada",
                    $"Locker {codigo} · {r.PesoDeclaradoKg:0.##} kg · ${r.Costo:0.00}", r.Inicio, r.Id, codigo, "info"));
                if (r.Estado == RentaEstado.Excedida)
                    items.Add(new($"renta-{r.Id}-excedida", "renta", "Renta vencida",
                        "Extiéndela para poder abrir el locker.", r.Fin, r.Id, codigo, "alerta"));
                if (r.FechaFinalizacion is { } fin)
                    items.Add(new($"renta-{r.Id}-fin", "renta",
                        r.Estado == RentaEstado.Cancelada ? "Renta cancelada" : "Renta finalizada",
                        r.NotaAdministrador ?? (r.PesoFinalKg is { } p ? $"Peso final {p:0.##} kg" : "Locker liberado"),
                        fin, r.Id, codigo, r.Estado == RentaEstado.Cancelada ? "info" : "exito"));
            }

            var comandos = await db.ComandosDispositivo.AsNoTracking()
                .Where(c => global || c.UsuarioId == usuarioId)
                .OrderByDescending(c => c.CreadoUtc).Take(take).ToListAsync(ct);
            foreach (var c in comandos)
            {
                var (titulo, nivel) = c.Estado switch
                {
                    ComandoEstado.Ejecutado => ("Locker abierto", "exito"),
                    ComandoEstado.Rechazado => ("Apertura rechazada", "alerta"),
                    ComandoEstado.Expirado => ("El locker no respondió", "alerta"),
                    ComandoEstado.ErrorEnvio => ("No se pudo enviar la apertura", "alerta"),
                    _ => ("Apertura solicitada", "info")
                };
                items.Add(new($"comando-{c.CommandId}", "comando", titulo,
                    c.RespuestaDispositivo ?? $"Locker {c.LockerCodigo}", c.ActualizadoUtc ?? c.CreadoUtc,
                    c.RentaId, c.LockerCodigo, nivel));
            }

            // Eventos físicos de los lockers durante el periodo de cada renta del usuario.
            var ventanas = rentas.Select(r => (Codigo: codigos.GetValueOrDefault(r.LockerId), Desde: r.Inicio,
                Hasta: r.FechaFinalizacion ?? ahora, r.Id)).ToList();
            var desde = ventanas.Count > 0 ? ventanas.Min(v => v.Desde) : ahora;
            var codigosUsuario = ventanas.Select(v => v.Codigo).Distinct().ToList();
            var eventos = await db.EventosDispositivo.AsNoTracking()
                .Where(e => e.Tipo != "ComandoEjecutado" && e.Tipo != "ComandoRechazado")
                .Where(e => global || (codigosUsuario.Contains(e.LockerCodigo) && e.RecibidoUtc >= desde))
                .OrderByDescending(e => e.RecibidoUtc).Take(take * 2).ToListAsync(ct);
            foreach (var e in eventos)
            {
                var renta = ventanas.FirstOrDefault(v => v.Codigo == e.LockerCodigo && e.RecibidoUtc >= v.Desde && e.RecibidoUtc <= v.Hasta);
                if (!global && renta.Codigo is null) continue;
                var (titulo, detalle, nivel) = e.Tipo switch
                {
                    "DevolucionConfirmada" => ("Locker vacío y cerrado", "La Raspberry confirmó la devolución.", "exito"),
                    "PresenciaDetectada" => ("Objeto detectado", "El locker detectó contenido.", "info"),
                    "Falla" => ("Falla de sensores", "El locker reportó lecturas inválidas.", "alerta"),
                    _ => (e.Tipo, "Evento del locker.", "info")
                };
                items.Add(new($"evento-{e.EventId}", "evento", titulo, detalle, e.RecibidoUtc,
                    renta.Codigo is null ? null : renta.Id, e.LockerCodigo, nivel));
            }

            return Results.Ok(items.OrderByDescending(i => i.FechaUtc).Take(take));
        }).RequireAuthorization();
    }
}
