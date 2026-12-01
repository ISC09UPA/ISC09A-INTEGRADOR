using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>Datos que envía el sensor (o el dispositivo) en el POST.</summary>
public class CrearLecturaDto
{
    [Required, MaxLength(50)]
    public string SensorId { get; set; } = string.Empty;

    [Required, MaxLength(30)]
    public string Tipo { get; set; } = string.Empty;

    [Required]
    public double? Valor { get; set; }

    [Required, MaxLength(10)]
    public string Unidad { get; set; } = string.Empty;

    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    /// <summary>Si no se envía, se usa la hora del servidor.</summary>
    public DateTime? FechaHora { get; set; }
}

/// <summary>Datos que regresa la API.</summary>
public class LecturaDto
{
    public int Id { get; set; }
    public string SensorId { get; set; } = string.Empty;
    public string Tipo { get; set; } = string.Empty;
    public double Valor { get; set; }
    public string Unidad { get; set; } = string.Empty;
    public int? InvernaderoId { get; set; }
    public DateTime FechaHora { get; set; }
}

/// <summary>Filtros opcionales del GET.</summary>
public class FiltroExportacionLecturasDto
{
    public string? SensorId { get; set; }
    public string? Tipo { get; set; }

    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }
    public DateTime? Desde { get; set; }
    public DateTime? Hasta { get; set; }
}

public class FiltroLecturasDto : FiltroExportacionLecturasDto
{
    /// <summary>Máximo de lecturas a devolver (1-1000, por defecto 100).</summary>
    [Range(1, 1000)]
    public int Limite { get; set; } = 100;
}

/// <summary>Filtros del resumen diario (GET /api/Lecturas/diario).</summary>
public class FiltroResumenDiarioDto
{
    /// <summary>Días hacia atrás, contando hoy (1-90, por defecto 14).</summary>
    [Range(1, 90)]
    public int Dias { get; set; } = 14;

    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    /// <summary>Diferencia con UTC en minutos para cortar los días en hora local (México: -360).</summary>
    [Range(-720, 840)]
    public int UtcOffsetMin { get; set; } = -360;
}

/// <summary>Promedio, mínimo y máximo de un tipo de lectura en un día (hora local).</summary>
public class ResumenDiarioDto
{
    /// <summary>Fecha local en formato yyyy-MM-dd.</summary>
    public string Dia { get; set; } = string.Empty;
    public string Tipo { get; set; } = string.Empty;
    public double Promedio { get; set; }
    public double Minimo { get; set; }
    public double Maximo { get; set; }
    public int Cantidad { get; set; }
}
