using LockerSmart.Domain.Enums;

namespace LockerSmart.Domain.Entities;

public class Usuario
{
    public int Id { get; set; }
    public string Nombre { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";
    public Rol Rol { get; set; } = Rol.Usuario;
    public string? FaceId { get; set; }
    public string? FotoUrl { get; set; }

    /// <summary>Token de Expo Push del celular del usuario.</summary>
    public string? PushToken { get; set; }

    /// <summary>Recuperación de contraseña: hash del código enviado por correo.</summary>
    public string? ResetCodigoHash { get; set; }
    public DateTime? ResetExpiraUtc { get; set; }
    public int ResetIntentos { get; set; }
}
