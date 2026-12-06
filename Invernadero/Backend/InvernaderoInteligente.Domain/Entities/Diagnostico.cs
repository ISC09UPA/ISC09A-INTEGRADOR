using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>
/// Resultado de analizar una foto de la planta con Custom Vision (especie + estado)
/// combinado con la última humedad de suelo registrada (fusión de sensores, SCRUM-49/70).
/// </summary>
public class Diagnostico
{
    public int Id { get; set; }

    /// <summary>Invernadero al que pertenece la planta (opcional).</summary>
    public int? InvernaderoId { get; set; }

    /// <summary>Fecha y hora del análisis en UTC.</summary>
    public DateTime FechaHora { get; set; } = DateTime.UtcNow;

    /// <summary>Especie con mayor probabilidad (proyecto cv-invernadero).</summary>
    [MaxLength(60)]
    public string? Especie { get; set; }

    public double? ProbabilidadEspecie { get; set; }

    /// <summary>Estado de la planta con mayor probabilidad (proyecto cv-enfermedadesplants).</summary>
    [MaxLength(60)]
    public string? Estado { get; set; }

    public double? ProbabilidadEstado { get; set; }

    /// <summary>Humedad de suelo usada en la fusión (última lectura "humedad_suelo").</summary>
    public double? HumedadSuelo { get; set; }

    /// <summary>"ok", "atencion", "critico" o "sin_datos".</summary>
    [Required, MaxLength(20)]
    public string Nivel { get; set; } = "sin_datos";

    /// <summary>Texto que se muestra al usuario en la app.</summary>
    [Required, MaxLength(300)]
    public string Recomendacion { get; set; } = string.Empty;

    /// <summary>"app" (foto del celular) o "camara" (cámara de la Raspberry).</summary>
    [Required, MaxLength(20)]
    public string Origen { get; set; } = "app";

    /// <summary>Foto analizada en Blob Storage (null si no se pudo guardar o ya se borró por antigüedad).</summary>
    [MaxLength(200)]
    public string? FotoBlob { get; set; }
}
