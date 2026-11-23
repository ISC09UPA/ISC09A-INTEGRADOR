using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Infrastructure.DataAccess;

public sealed class DiagnosticoDao(InvernaderoDbContext db) : IDiagnosticoDao
{
    public async Task AgregarAsync(Diagnostico diagnostico, CancellationToken ct = default)
    {
        db.Diagnosticos.Add(diagnostico);
        await db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<Diagnostico>> ObtenerAsync(
        FiltroDiagnosticosDto filtro,
        CancellationToken ct = default)
    {
        var query = db.Diagnosticos.AsNoTracking();
        if (filtro.InvernaderoId.HasValue)
            query = query.Where(d => d.InvernaderoId == filtro.InvernaderoId);

        return await query
            .OrderByDescending(d => d.FechaHora)
            .Take(filtro.Limite)
            .ToListAsync(ct);
    }

    public Task<Diagnostico?> ObtenerPorIdAsync(int id, CancellationToken ct = default) =>
        db.Diagnosticos.AsNoTracking().FirstOrDefaultAsync(d => d.Id == id, ct);

    public Task<Diagnostico?> ObtenerUltimoAsync(int? invernaderoId, CancellationToken ct = default)
    {
        var query = db.Diagnosticos.AsNoTracking();
        if (invernaderoId.HasValue)
            query = query.Where(d => d.InvernaderoId == invernaderoId);

        return query.OrderByDescending(d => d.FechaHora).FirstOrDefaultAsync(ct);
    }
}
