using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Infrastructure.DataAccess;

public sealed class LecturaDao(InvernaderoDbContext db, TimeProvider tiempo) : ILecturaDao
{
    /// <summary>Máximo de filas del CSV (≈ 6 meses con 7 sensores cada minuto: usar desde/hasta para más).</summary>
    public const int MaxFilasExportacion = 100_000;

    public async Task<IReadOnlyList<LecturaSensor>> ObtenerActualesAsync(
        FiltroLecturasActualesDto filtro,
        CancellationToken ct = default)
    {
        var desde = tiempo.GetUtcNow().UtcDateTime.AddDays(-filtro.Dias);
        var query = db.Lecturas.AsNoTracking().Where(l => l.FechaHora >= desde);
        if (filtro.InvernaderoId.HasValue)
            query = query.Where(l => l.InvernaderoId == filtro.InvernaderoId);

        // Fecha más reciente de cada tipo y luego esas filas (se traduce igual en SQLite y SQL Server)
        var ultimasFechas = query
            .GroupBy(l => l.Tipo)
            .Select(g => new { Tipo = g.Key, FechaHora = g.Max(l => l.FechaHora) });

        var candidatas = await query
            .Join(ultimasFechas,
                l => new { l.Tipo, l.FechaHora },
                u => new { u.Tipo, u.FechaHora },
                (l, _) => l)
            .ToListAsync(ct);

        // Si dos sensores del mismo tipo mandaron a la misma hora, queda la de Id mayor (una fila por tipo)
        return candidatas
            .GroupBy(l => l.Tipo)
            .Select(g => g.MaxBy(l => l.Id)!)
            .OrderBy(l => l.Tipo, StringComparer.Ordinal)
            .ToList();
    }

    public Task<bool> ExisteAsync(
        string sensorId,
        string tipo,
        DateTime fechaHora,
        CancellationToken ct = default) =>
        db.Lecturas.AnyAsync(l =>
            l.SensorId == sensorId &&
            l.Tipo == tipo &&
            l.FechaHora == fechaHora, ct);

    public async Task AgregarAsync(LecturaSensor lectura, CancellationToken ct = default)
    {
        db.Lecturas.Add(lectura);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ErroresBd.EsDuplicado(ex))
        {
            throw new RegistroDuplicadoException(
                $"Ya existe una lectura del sensor '{lectura.SensorId}' ({lectura.Tipo}) en {lectura.FechaHora:O}.");
        }
    }

    public async Task<IReadOnlyList<LecturaSensor>> ObtenerAsync(
        FiltroLecturasDto filtro,
        CancellationToken ct = default)
    {
        return await AplicarFiltros(filtro)
            .OrderByDescending(l => l.FechaHora)
            .Take(filtro.Limite)
            .ToListAsync(ct);
    }

    public async Task<IReadOnlyList<LecturaSensor>> ObtenerParaExportacionAsync(
        FiltroExportacionLecturasDto filtro,
        CancellationToken ct = default)
    {
        // Tope de filas: sin filtros era toda la tabla en memoria. Se toman las más recientes
        // y se devuelven en orden cronológico.
        var recientes = await AplicarFiltros(filtro)
            .OrderByDescending(l => l.FechaHora)
            .ThenByDescending(l => l.Id)
            .Take(MaxFilasExportacion)
            .ToListAsync(ct);
        recientes.Reverse();
        return recientes;
    }

    public Task<LecturaSensor?> ObtenerPorIdAsync(int id, CancellationToken ct = default) =>
        db.Lecturas.AsNoTracking().FirstOrDefaultAsync(l => l.Id == id, ct);

    public Task<LecturaSensor?> ObtenerUltimaAsync(
        string tipo,
        int? invernaderoId,
        CancellationToken ct = default)
    {
        var query = db.Lecturas.AsNoTracking().Where(l => l.Tipo == tipo);
        if (invernaderoId.HasValue)
            query = query.Where(l => l.InvernaderoId == invernaderoId);

        return query.OrderByDescending(l => l.FechaHora).FirstOrDefaultAsync(ct);
    }

    public async Task<IReadOnlyList<ResumenDiarioDto>> ObtenerResumenDiarioAsync(
        FiltroResumenDiarioDto filtro,
        CancellationToken ct = default)
    {
        // Inicio del primer día en hora local, convertido a UTC para filtrar
        var hoyLocal = DateTime.UtcNow.AddMinutes(filtro.UtcOffsetMin).Date;
        var desdeUtc = hoyLocal.AddDays(-(filtro.Dias - 1)).AddMinutes(-filtro.UtcOffsetMin);
        var offset = filtro.UtcOffsetMin;

        var query = db.Lecturas.AsNoTracking().Where(l => l.FechaHora >= desdeUtc);
        if (filtro.InvernaderoId.HasValue)
            query = query.Where(l => l.InvernaderoId == filtro.InvernaderoId);

        var filas = await query
            .GroupBy(l => new { Dia = l.FechaHora.AddMinutes(offset).Date, l.Tipo })
            .Select(g => new
            {
                g.Key.Dia,
                g.Key.Tipo,
                Promedio = g.Average(x => x.Valor),
                Minimo = g.Min(x => x.Valor),
                Maximo = g.Max(x => x.Valor),
                Cantidad = g.Count()
            })
            .ToListAsync(ct);

        return filas
            .OrderBy(f => f.Dia).ThenBy(f => f.Tipo)
            .Select(f => new ResumenDiarioDto
            {
                Dia = f.Dia.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture),
                Tipo = f.Tipo,
                Promedio = Math.Round(f.Promedio, 2),
                Minimo = f.Minimo,
                Maximo = f.Maximo,
                Cantidad = f.Cantidad
            })
            .ToList();
    }

    private IQueryable<LecturaSensor> AplicarFiltros(FiltroExportacionLecturasDto filtro)
    {
        var query = db.Lecturas.AsNoTracking().AsQueryable();

        if (!string.IsNullOrWhiteSpace(filtro.SensorId))
            query = query.Where(l => l.SensorId == filtro.SensorId);

        if (!string.IsNullOrWhiteSpace(filtro.Tipo))
        {
            var tipo = filtro.Tipo.Trim().ToLowerInvariant();
            query = query.Where(l => l.Tipo == tipo);
        }

        if (filtro.InvernaderoId.HasValue)
            query = query.Where(l => l.InvernaderoId == filtro.InvernaderoId);

        if (filtro.Desde.HasValue)
            query = query.Where(l => l.FechaHora >= filtro.Desde.Value.ToUniversalTime());

        if (filtro.Hasta.HasValue)
            query = query.Where(l => l.FechaHora <= filtro.Hasta.Value.ToUniversalTime());

        return query;
    }
}
