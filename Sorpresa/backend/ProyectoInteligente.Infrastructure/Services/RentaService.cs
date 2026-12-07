using LockerSmart.Application.Interfaces;
using LockerSmart.Domain.Entities;
using LockerSmart.Domain.Enums;
using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;

namespace LockerSmart.Infrastructure.Services;

public class RentaService(AppDbContext db, IConfiguration? cfg = null) : IRentaService
{
    public const int MaxHorasExtension = 72;

    /// <summary>Tarifa por hora predeterminada (MXN) si Rentas:TarifaPorHora no está configurada.</summary>
    public const decimal TarifaPorHoraPredeterminada = 15m;

    /// <summary>Tarifa por hora (MXN) configurada en Rentas:TarifaPorHora; nunca es 0 ni negativa.</summary>
    public static decimal LeerTarifaPorHora(IConfiguration? configuracion) =>
        decimal.TryParse(configuracion?["Rentas:TarifaPorHora"], System.Globalization.NumberStyles.Number,
            System.Globalization.CultureInfo.InvariantCulture, out var t) && t > 0 ? t : TarifaPorHoraPredeterminada;

    private decimal TarifaPorHora => LeerTarifaPorHora(cfg);

    /// <summary>Si es true, solo se asignan lockers cuya Raspberry envió latido reciente.</summary>
    private bool ExigirLatido => string.Equals(cfg?["Dispositivos:ExigirLatidoParaRentar"], "true",
        StringComparison.OrdinalIgnoreCase);

    private TimeSpan LatidoVigente => TimeSpan.FromSeconds(
        int.TryParse(cfg?["Dispositivos:LatidoVigenteSegundos"], out var s) && s > 0 ? s : 180);

    public async Task<Renta?> CrearAsync(
        int usuarioId,
        double pesoDeclaradoKg,
        int duracionHoras,
        string? claveIdempotencia = null)
    {
        if (pesoDeclaradoKg <= 0 || duracionHoras <= 0)
            return null;

        await using var tx = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable);

        var limiteLatido = DateTime.UtcNow - LatidoVigente;
        var exigirLatido = ExigirLatido;
        var candidatos = await db.Lockers
            .Where(l => l.Estado == LockerEstado.Disponible && l.PesoMaximoKg >= pesoDeclaradoKg)
            .Where(l => !exigirLatido || (l.UltimoLatidoUtc != null && l.UltimoLatidoUtc >= limiteLatido))
            .OrderBy(l => l.PesoMaximoKg)
            .ThenBy(l => l.Codigo)
            .Select(l => l.Id)
            .ToListAsync();

        Locker? locker = null;
        foreach (var lockerId in candidatos)
        {
            var actualizados = await db.Lockers
                .Where(l => l.Id == lockerId && l.Estado == LockerEstado.Disponible)
                .ExecuteUpdateAsync(setters => setters.SetProperty(l => l.Estado, LockerEstado.Ocupado));
            if (actualizados == 1)
            {
                locker = await db.Lockers.FirstAsync(l => l.Id == lockerId);
                break;
            }
        }

        if (locker is null)
        {
            await tx.RollbackAsync();
            return null;
        }

        var inicio = DateTime.UtcNow;

        var renta = new Renta
        {
            UsuarioId = usuarioId,
            LockerId = locker.Id,
            Inicio = inicio,
            Fin = inicio.AddHours(duracionHoras),
            PesoDeclaradoKg = pesoDeclaradoKg,
            Estado = RentaEstado.Activa,
            Costo = TarifaPorHora * duracionHoras,
            ClaveIdempotencia = string.IsNullOrWhiteSpace(claveIdempotencia) ? null : claveIdempotencia
        };

        db.Rentas.Add(renta);

        await db.SaveChangesAsync();
        await tx.CommitAsync();

        return renta;
    }

    public Task<Renta?> ObtenerAsync(int id) =>
        db.Rentas.FirstOrDefaultAsync(r => r.Id == id);

    public Task<Renta?> ObtenerPorClaveAsync(int usuarioId, string claveIdempotencia) =>
        db.Rentas.FirstOrDefaultAsync(r => r.UsuarioId == usuarioId && r.ClaveIdempotencia == claveIdempotencia);

    public Task<List<Renta>> ListarPorUsuarioAsync(int usuarioId) =>
        db.Rentas
            .Where(r => r.UsuarioId == usuarioId)
            .OrderByDescending(r => r.Inicio)
            .ToListAsync();

    public Task<List<Renta>> ListarActivasAsync() =>
        db.Rentas
            .Where(r => r.Estado == RentaEstado.Activa ||
                        r.Estado == RentaEstado.Excedida)
            .OrderBy(r => r.Fin)
            .ToListAsync();



    public async Task<PaginaRentas> ListarAsync(
        int? usuarioId, RentaEstado? estado, bool soloVigentes, int pagina, int tamano)
    {
        pagina = Math.Max(1, pagina);
        tamano = Math.Clamp(tamano, 1, 100);
        var q = db.Rentas.AsNoTracking().AsQueryable();
        if (usuarioId is { } id) q = q.Where(r => r.UsuarioId == id);
        if (estado is { } e) q = q.Where(r => r.Estado == e);
        if (soloVigentes) q = q.Where(r => r.Estado == RentaEstado.Activa || r.Estado == RentaEstado.Excedida);
        var total = await q.CountAsync();
        q = soloVigentes ? q.OrderBy(r => r.Fin) : q.OrderByDescending(r => r.Inicio).ThenByDescending(r => r.Id);
        var rentas = await q.Skip((pagina - 1) * tamano).Take(tamano).ToListAsync();
        return new PaginaRentas(rentas, total);
    }

    public async Task<ResultadoRenta> CancelarAsync(int rentaId, int usuarioId, bool esAdmin)
    {
        var renta = await db.Rentas.FirstOrDefaultAsync(r => r.Id == rentaId);
        if (renta is null) return ResultadoRenta.Falla(ErrorRenta.NoEncontrada, "No existe la renta.");
        if (renta.UsuarioId != usuarioId && !esAdmin)
            return ResultadoRenta.Falla(ErrorRenta.Prohibida, "La renta no te pertenece.");
        if (renta.Estado != RentaEstado.Activa)
            return ResultadoRenta.Falla(ErrorRenta.Conflicto, "Solo se puede cancelar una renta activa.");

        // Si ya se abrió (o hay una apertura en curso) hay objetos dentro: se debe devolver, no cancelar.
        var usada = await db.ComandosDispositivo.AnyAsync(c => c.RentaId == rentaId &&
            (c.Estado == ComandoEstado.Ejecutado || c.Estado == ComandoEstado.Pendiente || c.Estado == ComandoEstado.Enviado));
        if (usada)
            return ResultadoRenta.Falla(ErrorRenta.Conflicto,
                "El locker ya se abrió para esta renta; retira tus objetos y ciérralo para finalizarla.");

        renta.Estado = RentaEstado.Cancelada;
        renta.FechaFinalizacion = DateTime.UtcNow;
        renta.Costo = 0;
        await LiberarLockerAsync(renta.LockerId);
        await db.SaveChangesAsync();
        return ResultadoRenta.Ok(renta);
    }

    public async Task<ResultadoRenta> ExtenderAsync(int rentaId, int usuarioId, bool esAdmin, int horas)
    {
        if (horas is < 1 or > MaxHorasExtension)
            return ResultadoRenta.Falla(ErrorRenta.Invalida, $"Puedes extender de 1 a {MaxHorasExtension} horas.");
        var renta = await db.Rentas.FirstOrDefaultAsync(r => r.Id == rentaId);
        if (renta is null) return ResultadoRenta.Falla(ErrorRenta.NoEncontrada, "No existe la renta.");
        if (renta.UsuarioId != usuarioId && !esAdmin)
            return ResultadoRenta.Falla(ErrorRenta.Prohibida, "La renta no te pertenece.");
        if (renta.Estado is not (RentaEstado.Activa or RentaEstado.Excedida))
            return ResultadoRenta.Falla(ErrorRenta.Conflicto, "Solo se puede extender una renta activa o excedida.");

        renta.Fin = renta.Fin.AddHours(horas);
        renta.Costo += TarifaPorHora * horas;
        renta.AvisoVencimientoEnviado = false;
        if (renta.Fin > DateTime.UtcNow) renta.Estado = RentaEstado.Activa;
        await db.SaveChangesAsync();
        return ResultadoRenta.Ok(renta);
    }

    public async Task<ResultadoRenta> FinalizarPorAdministradorAsync(int rentaId, string? nota)
    {
        var renta = await db.Rentas.FirstOrDefaultAsync(r => r.Id == rentaId);
        if (renta is null) return ResultadoRenta.Falla(ErrorRenta.NoEncontrada, "No existe la renta.");
        if (renta.Estado is not (RentaEstado.Activa or RentaEstado.Excedida))
            return ResultadoRenta.Falla(ErrorRenta.Conflicto, "La renta ya está cerrada.");

        renta.Estado = RentaEstado.Finalizada;
        renta.FechaFinalizacion = DateTime.UtcNow;
        renta.NotaAdministrador = string.IsNullOrWhiteSpace(nota) ? "Finalizada por el administrador."
            : nota.Trim()[..Math.Min(nota.Trim().Length, 500)];
        await LiberarLockerAsync(renta.LockerId);
        await db.SaveChangesAsync();
        return ResultadoRenta.Ok(renta);
    }

    private async Task LiberarLockerAsync(int lockerId)
    {
        var locker = await db.Lockers.FirstOrDefaultAsync(l => l.Id == lockerId);
        if (locker is { Estado: LockerEstado.Ocupado })
        {
            locker.Estado = LockerEstado.Disponible;
            locker.PesoActualKg = 0;
        }
    }

    public async Task<int> ActualizarVencidasAsync()
    {
        var ahora = DateTime.UtcNow;

        var vencidas = await db.Rentas
            .Where(r => r.Estado == RentaEstado.Activa &&
                        r.Fin <= ahora)
            .ToListAsync();

        foreach (var renta in vencidas)
            renta.Estado = RentaEstado.Excedida;

        await db.SaveChangesAsync();

        return vencidas.Count;
    }
}