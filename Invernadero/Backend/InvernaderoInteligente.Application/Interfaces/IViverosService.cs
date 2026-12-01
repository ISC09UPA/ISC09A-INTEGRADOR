using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Viveros reales cercanos y teselas del mapa (Azure Maps; la llave se queda en el servidor).</summary>
public interface IViverosService
{
    bool Configurado { get; }
    Task<ViverosCercanosDto> BuscarAsync(double lat, double lon, double radioKm, string? especie, CancellationToken ct = default);

    /// <summary>Imagen PNG de una tesela del mapa base (z/x/y).</summary>
    Task<byte[]> ObtenerTeselaAsync(int z, int x, int y, CancellationToken ct = default);
}
