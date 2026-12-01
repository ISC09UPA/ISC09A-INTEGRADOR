using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>Lo que manda la app al registrar una medición de la planta.</summary>
public class CrearMedicionDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    /// <summary>Día de la medición; si no se manda, hoy.</summary>
    public DateTime? Fecha { get; set; }

    [Required, Range(0.1, 500)]
    public double? AlturaCm { get; set; }

    [Required, Range(0, 10000)]
    public int? Hojas { get; set; }

    [MaxLength(200)]
    public string? Observaciones { get; set; }
}

public class MedicionDto
{
    public int Id { get; set; }
    public int? InvernaderoId { get; set; }

    /// <summary>yyyy-MM-dd</summary>
    public string Fecha { get; set; } = string.Empty;
    public double AlturaCm { get; set; }
    public int Hojas { get; set; }
    public string? Observaciones { get; set; }
}
