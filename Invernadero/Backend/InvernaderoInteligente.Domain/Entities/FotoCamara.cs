using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>Foto que sube la cámara de la Raspberry (se guardan solo las más recientes).</summary>
public class FotoCamara
{
    public int Id { get; set; }

    public int? InvernaderoId { get; set; }

    /// <summary>Cuándo la tomó la Raspberry, en UTC.</summary>
    public DateTime FechaHora { get; set; } = DateTime.UtcNow;

    /// <summary>"image/jpeg" o "image/png".</summary>
    [MaxLength(20)]
    public string ContentType { get; set; } = "image/jpeg";

    public byte[] Imagen { get; set; } = [];
}
