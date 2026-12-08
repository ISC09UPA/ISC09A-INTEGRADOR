using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>Foto que sube la cámara de la Raspberry. La imagen está en Blob Storage; aquí solo sus datos.</summary>
public class FotoCamara
{
    public int Id { get; set; }

    public int? InvernaderoId { get; set; }

    /// <summary>Cuándo la tomó la Raspberry, en UTC.</summary>
    public DateTime FechaHora { get; set; } = DateTime.UtcNow;

    /// <summary>"image/jpeg" o "image/png".</summary>
    [MaxLength(20)]
    public string ContentType { get; set; } = "image/jpeg";

    /// <summary>Nombre del archivo en el contenedor de fotos (camara/2026/12/...jpg).</summary>
    [Required, MaxLength(200)]
    public string BlobNombre { get; set; } = string.Empty;

    /// <summary>Tamaño de la imagen.</summary>
    public int Bytes { get; set; }
}
