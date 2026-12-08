namespace InvernaderoInteligente.Application.DTOs;

/// <summary>Vivero o centro de jardinería real (Azure Maps).</summary>
public class ViveroDto
{
    public string Id { get; set; } = string.Empty;
    public string Nombre { get; set; } = string.Empty;
    public string? Direccion { get; set; }
    public string? Telefono { get; set; }
    public double Latitud { get; set; }
    public double Longitud { get; set; }
    public double DistanciaKm { get; set; }
    public List<string> Categorias { get; set; } = [];
}

public class ViverosCercanosDto
{
    /// <summary>Especie que se busca (la detectada en la foto), solo para mostrarla.</summary>
    public string? Especie { get; set; }
    public double Latitud { get; set; }
    public double Longitud { get; set; }
    public double RadioKm { get; set; }
    public List<ViveroDto> Viveros { get; set; } = [];
}
