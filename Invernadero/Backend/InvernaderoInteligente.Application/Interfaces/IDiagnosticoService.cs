using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

public interface IDiagnosticoService
{
    /// <summary>Clasifica la foto, la fusiona con la humedad de suelo y guarda el diagnóstico.</summary>
    Task<DiagnosticoDto> AnalizarAsync(byte[] imagen, CrearDiagnosticoDto dto, CancellationToken ct = default);

    /// <summary>
    /// Foto de la cámara de la Raspberry ya guardada en Blob (<paramref name="fotoBlob"/>): diagnóstico con origen
    /// "camara". null si Custom Vision no está configurado.
    /// </summary>
    Task<DiagnosticoDto?> AnalizarCamaraAsync(byte[] imagen, int? invernaderoId, string fotoBlob, CancellationToken ct = default);

    /// <summary>La foto del diagnóstico, o null si no tiene (o ya se borró).</summary>
    Task<ArchivoFoto?> ObtenerImagenAsync(int id, CancellationToken ct = default);
    Task<IReadOnlyList<DiagnosticoDto>> ObtenerAsync(FiltroDiagnosticosDto filtro, CancellationToken ct = default);
    Task<DiagnosticoDto?> ObtenerPorIdAsync(int id, CancellationToken ct = default);
    Task<DiagnosticoDto?> ObtenerUltimoAsync(int? invernaderoId, string? origen = null, CancellationToken ct = default);
}
