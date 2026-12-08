using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>
/// Una petición con encabezado Idempotency-Key (la cola sin conexión de la app): si llega otra vez con la misma
/// llave se devuelve la respuesta guardada en vez de repetir la operación. Se conservan 7 días.
/// </summary>
public class SolicitudIdempotente
{
    public int UsuarioId { get; set; }

    [MaxLength(64)]
    public string Clave { get; set; } = string.Empty;

    /// <summary>Método y ruta ("POST /api/Diagnosticos"): la misma llave no sirve para otra operación.</summary>
    [MaxLength(120)]
    public string Ruta { get; set; } = string.Empty;

    /// <summary>0 mientras se procesa; después, el código HTTP de la respuesta guardada.</summary>
    public int Status { get; set; }

    [MaxLength(100)]
    public string? ContentType { get; set; }

    public string? Cuerpo { get; set; }

    public DateTime Fecha { get; set; }
}
