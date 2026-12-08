namespace InvernaderoInteligente.Application.DTOs;

/// <summary>Datos de una foto de la cámara (sin la imagen: esa se pide por su Id).</summary>
public class FotoCamaraDto
{
    public int Id { get; set; }
    public int? InvernaderoId { get; set; }
    public DateTime FechaHora { get; set; }
    public int Bytes { get; set; }
}

/// <summary>Imagen de una foto para devolverla tal cual.</summary>
public record ImagenFoto(byte[] Contenido, string ContentType, DateTime FechaHora);
