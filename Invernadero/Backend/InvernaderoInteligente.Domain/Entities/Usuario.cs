using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>Usuario de la app. Rol "admin" (control total) u "operador".</summary>
public class Usuario
{
    public int Id { get; set; }

    [MaxLength(80)]
    public string Nombre { get; set; } = string.Empty;

    /// <summary>En minúsculas; único.</summary>
    [MaxLength(120)]
    public string Email { get; set; } = string.Empty;

    /// <summary>PBKDF2-SHA256: "pbkdf2$iteraciones$sal$hash" (Base64).</summary>
    [MaxLength(200)]
    public string PasswordHash { get; set; } = string.Empty;

    [MaxLength(20)]
    public string Rol { get; set; } = "operador";

    public bool Activo { get; set; } = true;

    /// <summary>Si recibe por correo las alertas importantes (lo cambia el propio usuario en la app).</summary>
    public bool RecibirAlertas { get; set; } = true;
    public DateTime CreadoEn { get; set; } = DateTime.UtcNow;
}
