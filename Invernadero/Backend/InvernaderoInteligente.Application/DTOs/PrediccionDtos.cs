using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>Medición manual de la planta (la app la captura; no viene de sensores).</summary>
public class MedicionPlantaDto
{
    [Required]
    public DateTime? Fecha { get; set; }

    [Required, Range(0.1, 500)]
    public double? AlturaCm { get; set; }

    [Required, Range(0, 10000)]
    public double? Hojas { get; set; }
}

/// <summary>
/// Pide una predicción al modelo de Azure ML. La API completa las lecturas (promedio por hora,
/// últimos 10 días) y los riegos desde la base; la app solo manda las mediciones de la planta.
/// </summary>
public class SolicitarPrediccionDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    /// <summary>Al menos 2 mediciones (altura y hojas) de días distintos.</summary>
    [Required, MinLength(2)]
    public List<MedicionPlantaDto> Mediciones { get; set; } = [];
}

/// <summary>Respuesta del modelo (mismo contrato que Invernadero/ML/score.py).</summary>
public class PrediccionDto
{
    public string? ModeloVersion { get; set; }
    public string? MomentoDatos { get; set; }
    public double HorasHastaProximoRiego { get; set; }
    public string? MomentoProximoRiego { get; set; }
    public double AguaEstimada24hMl { get; set; }
    public double HorizonteDias { get; set; }
    public double CrecimientoEstimadoCm { get; set; }
    public double AlturaEstimadaCm { get; set; }
    public double HojasNuevasEstimadas { get; set; }
    public double? UmbralSugeridoPct { get; set; }

    /// <summary>Cuántas horas de lecturas y cuántos riegos se mandaron al modelo.</summary>
    public int HorasDeDatos { get; set; }
    public int RiegosUsados { get; set; }
}
