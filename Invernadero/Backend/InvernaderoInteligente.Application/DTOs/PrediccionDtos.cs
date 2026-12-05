using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>Medición manual de la planta (la app la captura; no viene de sensores).</summary>
public class MedicionPlantaDto
{
    [Required]
    public DateTime? Fecha { get; set; }

    [Required, Range(0.1, 500)]
    public double? AlturaCm { get; set; }

    [Required, Range(0d, 10000d)]
    public double? Hojas { get; set; }
}

/// <summary>
/// Pide una predicción al modelo (endpoint de Azure ML o el mismo modelo en ONNX dentro de la API). La API completa las lecturas (promedio por hora,
/// últimos 10 días) y los riegos desde la base; la app solo manda las mediciones de la planta.
/// </summary>
public class SolicitarPrediccionDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    /// <summary>
    /// Opcional: mediciones (altura y hojas). Si no se mandan, se usan las guardadas con
    /// POST /api/Mediciones.
    /// </summary>
    [MaxLength(100, ErrorMessage = "Máximo 100 mediciones.")]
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

    /// <summary>"real" o "demostracion" (menos de 8 días de lecturas o de 2 mediciones reales).</summary>
    public string Fuente { get; set; } = "real";

    /// <summary>Días distintos con lecturas reales en los últimos 10 días.</summary>
    public int DiasReales { get; set; }

    /// <summary>
    /// Qué corrió el modelo: "endpoint" (Azure ML, AzureMl__ScoringUri y AzureMl__Key) o "local" (el mismo modelo
    /// en ONNX dentro de la API, sin endpoint o si el endpoint falla).
    /// </summary>
    public string Motor { get; set; } = "local";
}
