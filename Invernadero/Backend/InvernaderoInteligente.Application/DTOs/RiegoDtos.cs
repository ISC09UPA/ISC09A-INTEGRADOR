using System.ComponentModel.DataAnnotations;
using InvernaderoInteligente.Application.Validacion;

namespace InvernaderoInteligente.Application.DTOs;

public class CrearRiegoDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    [MaxLength(50)]
    public string? Zona { get; set; }

    /// <summary>Si no se envía, se usa la hora del servidor.</summary>
    [NoEnElFuturo]
    public DateTime? FechaHoraInicio { get; set; }

    [Required, Range(1, 86400)]
    public int? DuracionSegundos { get; set; }

    /// <summary>Agua aplicada en mililitros (opcional).</summary>
    [Range(0d, 100000d)]
    public double? VolumenMl { get; set; }

    /// <summary>"automatico" o "manual". Por defecto "manual".</summary>
    [RegularExpression("^(automatico|manual|ia)$", ErrorMessage = "Origen debe ser 'automatico', 'manual' o 'ia'.")]
    public string? Origen { get; set; } = "manual";

    [Range(0d, 100d)]
    public double? HumedadDetectada { get; set; }

    [Range(0d, 100d)]
    public double? Umbral { get; set; }

    [Range(1, int.MaxValue)]
    public int? LecturaSensorId { get; set; }
}

public class RiegoDto
{
    public int Id { get; set; }
    public int? InvernaderoId { get; set; }
    public string? Zona { get; set; }
    public DateTime FechaHoraInicio { get; set; }
    public int DuracionSegundos { get; set; }
    public double? VolumenMl { get; set; }
    public string Origen { get; set; } = string.Empty;
    public double? HumedadDetectada { get; set; }
    public double? Umbral { get; set; }
    public int? LecturaSensorId { get; set; }
}

public class FiltroRiegosDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }
    [MaxLength(60)]
    public string? Zona { get; set; }
    [MaxLength(20)]
    public string? Origen { get; set; }
    public DateTime? Desde { get; set; }
    public DateTime? Hasta { get; set; }

    [Range(1, 1000)]
    public int Limite { get; set; } = 100;
}
