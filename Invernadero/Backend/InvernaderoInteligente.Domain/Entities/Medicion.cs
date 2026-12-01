using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>
/// Medición manual de la planta (altura y número de hojas) que captura la app.
/// El modelo de Azure ML la usa para estimar el crecimiento.
/// </summary>
public class Medicion
{
    public int Id { get; set; }

    public int? InvernaderoId { get; set; }

    /// <summary>Día de la medición (solo fecha, sin hora).</summary>
    public DateTime Fecha { get; set; }

    public double AlturaCm { get; set; }

    public int Hojas { get; set; }

    [MaxLength(200)]
    public string? Observaciones { get; set; }

    /// <summary>Cuándo se registró en la API (UTC).</summary>
    public DateTime CreadaEn { get; set; } = DateTime.UtcNow;
}
