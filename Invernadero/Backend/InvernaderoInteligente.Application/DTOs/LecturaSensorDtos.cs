using System.ComponentModel.DataAnnotations;
using InvernaderoInteligente.Application.Validacion;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>Datos que envía el sensor (o el dispositivo) en el POST.</summary>
public class CrearLecturaDto
{
    [Required, MaxLength(50)]
    public string SensorId { get; set; } = string.Empty;

    [Required, MaxLength(30)]
    public string Tipo { get; set; } = string.Empty;

    /// <summary>Lux llega a ~65 000; temperaturas bajo cero son posibles. Fuera de esto es un sensor dañado.</summary>
    [Required, Range(-50d, 200000d)]
    public double? Valor { get; set; }

    [Required, MaxLength(10)]
    public string Unidad { get; set; } = string.Empty;

    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    /// <summary>Si no se envía, se usa la hora del servidor. No puede estar en el futuro.</summary>
    [NoEnElFuturo]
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

/// <summary>
/// GET /api/Lecturas/actuales: la última lectura de cada tipo con su antigüedad. Si tiene más de
/// Lecturas__MinutosVigencia (5 por defecto), Vigente = false y la app muestra "—" con "última hace X".
/// </summary>
public class LecturaActualDto : LecturaDto
{
    /// <summary>Segundos desde que se tomó la lectura (según el reloj del servidor).</summary>
    public int AntiguedadSegundos { get; set; }

    /// <summary>false si es más vieja que la vigencia: no debe mostrarse como valor actual.</summary>
    public bool Vigente { get; set; }

    /// <summary>Minutos de vigencia que usó el servidor (para que la app use el mismo criterio).</summary>
    public int MinutosVigencia { get; set; }
}

/// <summary>App setting Lecturas__MinutosVigencia: una lectura más vieja no cuenta como "actual".</summary>
public class LecturasOpciones
{
    public int MinutosVigencia { get; set; } = 5;

    public TimeSpan Vigencia => TimeSpan.FromMinutes(Math.Max(1, MinutosVigencia));
}

/// <summary>Filtros opcionales del GET.</summary>
public class FiltroExportacionLecturasDto
{
    [MaxLength(50)]
    public string? SensorId { get; set; }

    [MaxLength(30)]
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

/// <summary>Filtros de GET /api/Lecturas/actuales (la última lectura de cada tipo).</summary>
public class FiltroLecturasActualesDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    /// <summary>
    /// Solo se buscan lecturas de los últimos N días (1-30, por defecto 7). Así la consulta usa el índice
    /// por fecha y no recorre todo el historial; un sensor sin datos en ese tiempo no aparece.
    /// </summary>
    [Range(1, 30)]
    public int Dias { get; set; } = 7;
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
