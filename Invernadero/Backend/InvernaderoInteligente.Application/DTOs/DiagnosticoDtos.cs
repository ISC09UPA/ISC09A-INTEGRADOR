using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>Datos que acompañan a la foto en POST /api/Diagnosticos (multipart/form-data).</summary>
public class CrearDiagnosticoDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    /// <summary>"app" o "camara". Por defecto "app".</summary>
    [RegularExpression("^(app|camara)$", ErrorMessage = "Origen debe ser 'app' o 'camara'.")]
    public string Origen { get; set; } = "app";
}

public class DiagnosticoDto
{
    public int Id { get; set; }
    public int? InvernaderoId { get; set; }
    public DateTime FechaHora { get; set; }
    public string? Especie { get; set; }
    public double? ProbabilidadEspecie { get; set; }
    public string? Estado { get; set; }
    public double? ProbabilidadEstado { get; set; }
    public double? HumedadSuelo { get; set; }
    public string Nivel { get; set; } = string.Empty;
    public string Recomendacion { get; set; } = string.Empty;
    public string Origen { get; set; } = string.Empty;

    /// <summary>true si hay foto guardada (GET /api/Diagnosticos/{id}/imagen).</summary>
    public bool TieneFoto { get; set; }
}

public class FiltroDiagnosticosDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    [Range(1, 200)]
    public int Limite { get; set; } = 20;

    /// <summary>Solo "app" (foto del teléfono) o "camara" (cámara de la Raspberry). Sin valor: los dos.</summary>
    [RegularExpression("^(app|camara)$", ErrorMessage = "Origen debe ser 'app' o 'camara'.")]
    public string? Origen { get; set; }
}

/// <summary>Etiqueta con mayor probabilidad que devolvió un modelo de Custom Vision.</summary>
public record ResultadoClasificacion(string Etiqueta, double Probabilidad);

/// <summary>
/// Configuración de Custom Vision (sección "CustomVision" / app settings CustomVision__*).
/// Las llaves NUNCA van en el repo: solo en App Service o en user-secrets.
/// </summary>
public class CustomVisionOpciones
{
    /// <summary>Endpoint del recurso de PREDICCIÓN (CVInvernadero-Prediction).</summary>
    public string? PredictionEndpoint { get; set; }

    public string? PredictionKey { get; set; }

    /// <summary>Proyecto cv-invernadero (identificar especie).</summary>
    public ModeloCustomVision Especies { get; set; } = new();

    /// <summary>Proyecto cv-enfermedadesplants (estado de la planta).</summary>
    public ModeloCustomVision Estado { get; set; } = new();
}

public class ModeloCustomVision
{
    public string? ProjectId { get; set; }

    /// <summary>Nombre con el que se publicó la iteración (botón "Publish").</summary>
    public string? PublishedName { get; set; }
}
