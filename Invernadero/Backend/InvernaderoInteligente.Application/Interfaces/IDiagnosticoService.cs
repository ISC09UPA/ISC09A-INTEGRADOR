using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

public interface IDiagnosticoService
{
    /// <summary>Clasifica la foto, la fusiona con la humedad de suelo y guarda el diagnóstico.</summary>
    Task<DiagnosticoDto> AnalizarAsync(byte[] imagen, CrearDiagnosticoDto dto, CancellationToken ct = default);
    Task<IReadOnlyList<DiagnosticoDto>> ObtenerAsync(FiltroDiagnosticosDto filtro, CancellationToken ct = default);
    Task<DiagnosticoDto?> ObtenerPorIdAsync(int id, CancellationToken ct = default);
    Task<DiagnosticoDto?> ObtenerUltimoAsync(int? invernaderoId, CancellationToken ct = default);
}
