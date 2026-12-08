using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Application.DTOs;

public class BitacoraComandoDto
{
    public int Id { get; set; }
    public DateTime FechaHora { get; set; }
    public int? UsuarioId { get; set; }
    public string? Usuario { get; set; }
    public string? Rol { get; set; }
    public string Accion { get; set; } = string.Empty;
    public string? Parametros { get; set; }
    public string Origen { get; set; } = string.Empty;
    public string Resultado { get; set; } = string.Empty;
    public int? Status { get; set; }
    public string? Mensaje { get; set; }
}

/// <summary>GET /api/Bitacora: más recientes primero.</summary>
public class FiltroBitacoraDto
{
    [Range(1, 100_000)]
    public int Pagina { get; set; } = 1;

    [Range(1, 100)]
    public int Tamano { get; set; } = 50;

    [MaxLength(30)]
    public string? Accion { get; set; }

    [MaxLength(20)]
    public string? Resultado { get; set; }
}

public class PaginaDto<T>
{
    public int Pagina { get; set; }
    public int Tamano { get; set; }
    public int Total { get; set; }
    public IReadOnlyList<T> Elementos { get; set; } = [];
}
