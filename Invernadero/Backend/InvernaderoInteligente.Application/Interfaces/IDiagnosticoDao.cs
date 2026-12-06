using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Application.Interfaces;

public interface IDiagnosticoDao
{
    Task AgregarAsync(Diagnostico diagnostico, CancellationToken ct = default);
    Task<IReadOnlyList<Diagnostico>> ObtenerAsync(FiltroDiagnosticosDto filtro, CancellationToken ct = default);
    Task<Diagnostico?> ObtenerPorIdAsync(int id, CancellationToken ct = default);
    Task<Diagnostico?> ObtenerUltimoAsync(int? invernaderoId, string? origen = null, CancellationToken ct = default);
}
