using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Clasifica fotos de plantas (implementación: Custom Vision).</summary>
public interface IClasificadorImagenes
{
    bool EspeciesConfigurado { get; }
    bool EstadoConfigurado { get; }

    /// <summary>Devuelve null si el modelo de especies no está configurado.</summary>
    Task<ResultadoClasificacion?> ClasificarEspecieAsync(byte[] imagen, CancellationToken ct = default);

    /// <summary>Devuelve null si el modelo de estado no está configurado.</summary>
    Task<ResultadoClasificacion?> ClasificarEstadoAsync(byte[] imagen, CancellationToken ct = default);
}
