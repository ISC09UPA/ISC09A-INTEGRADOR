using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Mediciones manuales de la planta (altura y hojas).</summary>
public interface IMedicionService
{
    /// <summary>Guarda la medición; si ya hay una ese día para ese invernadero, la reemplaza.</summary>
    Task<MedicionDto> GuardarAsync(CrearMedicionDto dto, CancellationToken ct = default);

    /// <summary>Mediciones en orden cronológico (las más recientes `limite`).</summary>
    Task<IReadOnlyList<MedicionDto>> ObtenerAsync(int? invernaderoId, int limite, CancellationToken ct = default);
}
