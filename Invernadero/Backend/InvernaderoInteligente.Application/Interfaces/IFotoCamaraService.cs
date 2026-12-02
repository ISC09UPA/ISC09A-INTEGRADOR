using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Fotos de la cámara de la Raspberry.</summary>
public interface IFotoCamaraService
{
    /// <summary>Guarda la foto y borra las más viejas de ese invernadero (se conservan las últimas).</summary>
    Task<FotoCamaraDto> GuardarAsync(byte[] imagen, string contentType, int? invernaderoId, DateTime? fechaHora,
        CancellationToken ct = default);

    Task<FotoCamaraDto?> ObtenerUltimaAsync(int? invernaderoId, CancellationToken ct = default);

    Task<ImagenFoto?> ObtenerImagenAsync(int id, CancellationToken ct = default);
}
