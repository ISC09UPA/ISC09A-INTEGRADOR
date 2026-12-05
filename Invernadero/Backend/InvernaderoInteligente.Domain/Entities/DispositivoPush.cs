using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>Teléfono registrado para recibir push (ExponentPushToken[...]).</summary>
public class DispositivoPush
{
    public int Id { get; set; }

    [MaxLength(200)]
    public string Token { get; set; } = string.Empty;

    [MaxLength(20)]
    public string? Plataforma { get; set; }

    [MaxLength(120)]
    public string? Usuario { get; set; }

    /// <summary>Dueño del teléfono (la sesión que lo registró). Solo reciben push los usuarios activos y verificados.</summary>
    public int? UsuarioId { get; set; }

    public bool Activo { get; set; } = true;
    public DateTime ActualizadoEn { get; set; } = DateTime.UtcNow;
}
