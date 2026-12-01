using System.Globalization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Infrastructure.Services;

public sealed class MedicionService(InvernaderoDbContext db) : IMedicionService
{
    public async Task<MedicionDto> GuardarAsync(CrearMedicionDto dto, CancellationToken ct = default)
    {
        var fecha = (dto.Fecha ?? DateTime.UtcNow).Date;
        var medicion = await db.Mediciones.FirstOrDefaultAsync(
            m => m.InvernaderoId == dto.InvernaderoId && m.Fecha == fecha, ct);

        if (medicion is null)
        {
            medicion = new Medicion { InvernaderoId = dto.InvernaderoId, Fecha = fecha };
            db.Mediciones.Add(medicion);
        }

        // Una medición por día: si se vuelve a registrar el mismo día, se corrige
        medicion.AlturaCm = dto.AlturaCm!.Value;
        medicion.Hojas = dto.Hojas!.Value;
        medicion.Observaciones = dto.Observaciones;
        medicion.CreadaEn = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
        return ADto(medicion);
    }

    public async Task<IReadOnlyList<MedicionDto>> ObtenerAsync(int? invernaderoId, int limite, CancellationToken ct = default)
    {
        var query = db.Mediciones.AsNoTracking();
        if (invernaderoId.HasValue)
            query = query.Where(m => m.InvernaderoId == invernaderoId);

        var mediciones = await query
            .OrderByDescending(m => m.Fecha)
            .Take(limite)
            .ToListAsync(ct);
        return mediciones.OrderBy(m => m.Fecha).Select(ADto).ToList();
    }

    private static MedicionDto ADto(Medicion m) => new()
    {
        Id = m.Id,
        InvernaderoId = m.InvernaderoId,
        Fecha = m.Fecha.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        AlturaCm = m.AlturaCm,
        Hojas = m.Hojas,
        Observaciones = m.Observaciones
    };
}
