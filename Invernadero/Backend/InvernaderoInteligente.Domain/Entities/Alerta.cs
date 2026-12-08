using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>
/// Aviso generado por las reglas al guardar lecturas o riegos (o por el timer de "sin datos").
/// Se manda por push (Expo) y, si no es informativo, por correo (Azure Communication Services).
/// </summary>
public class Alerta
{
    public int Id { get; set; }
    public int? InvernaderoId { get; set; }

    /// <summary>deposito_vacio, estres_hidrico, temperatura_alta, enfermedad_detectada, riego_realizado, dispositivo_desconectado.</summary>
    [MaxLength(40)]
    public string Tipo { get; set; } = string.Empty;

    /// <summary>critica, advertencia o info.</summary>
    [MaxLength(20)]
    public string Nivel { get; set; } = "info";

    [MaxLength(120)]
    public string Titulo { get; set; } = string.Empty;

    [MaxLength(400)]
    public string Mensaje { get; set; } = string.Empty;

    public double? Valor { get; set; }
    public DateTime FechaHora { get; set; } = DateTime.UtcNow;

    /// <summary>
    /// Fin del episodio (UTC): el valor volvió a la normalidad. Mientras sea null la alerta sigue abierta y no se
    /// crea otra del mismo tipo. Los avisos instantáneos (riego realizado) nacen ya resueltos.
    /// </summary>
    public DateTime? ResueltaEn { get; set; }

    /// <summary>Ya no se usa: las leídas son por usuario (tabla AlertasLeidas). Se conserva por la columna vieja.</summary>
    public bool Leida { get; set; }
    public bool CorreoEnviado { get; set; }
    public bool PushEnviado { get; set; }
}
