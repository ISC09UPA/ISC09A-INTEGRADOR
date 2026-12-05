using LockerSmart.Domain.Enums;

namespace LockerSmart.Domain.Entities;

public class Renta
{
    public int Id { get; set; }
    public int UsuarioId { get; set; }
    public int LockerId { get; set; }

    public DateTime Inicio { get; set; } = DateTime.UtcNow;
    public DateTime Fin { get; set; }
    public DateTime? FechaFinalizacion { get; set; }

    public double PesoDeclaradoKg { get; set; }
    public double? PesoInicialKg { get; set; }
    public double? PesoFinalKg { get; set; }

    public RentaEstado Estado { get; set; } = RentaEstado.Activa;

    /// <summary>Costo calculado con la tarifa por hora vigente (MXN).</summary>
    public decimal Costo { get; set; }

    /// <summary>Ya se avisó al usuario que la renta está por vencer.</summary>
    public bool AvisoVencimientoEnviado { get; set; }

    /// <summary>Nota del administrador al resolver una renta excedida.</summary>
    public string? NotaAdministrador { get; set; }

    /// <summary>
    /// Idempotency-Key con la que la app creó la renta (reenvíos desde el modo sin conexión).
    /// Único por usuario: sobrevive reinicios y varias instancias del backend.
    /// </summary>
    [System.Text.Json.Serialization.JsonIgnore]
    public string? ClaveIdempotencia { get; set; }
}