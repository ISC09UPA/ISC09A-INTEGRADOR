using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>Usuario de la app. Rol "admin", "operador" o "visitante" (ver <see cref="Roles"/>).</summary>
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
    public string Rol { get; set; } = Roles.Visitante;

    public bool Activo { get; set; } = true;

    /// <summary>Si recibe por correo las alertas importantes (lo cambia el propio usuario en la app).</summary>
    public bool RecibirAlertas { get; set; } = true;
    public DateTime CreadoEn { get; set; } = DateTime.UtcNow;

    /// <summary>
    /// Confirmó su correo con el código de 6 dígitos. Las cuentas creadas por un admin y las que ya
    /// existían quedan verificadas (default 1 en la base); el registro público empieza en false.
    /// </summary>
    public bool EmailVerificado { get; set; } = true;

    /// <summary>Hash PBKDF2 del código vigente (null si no hay código o ya se agotaron los intentos).</summary>
    [MaxLength(200)]
    public string? CodigoVerificacionHash { get; set; }

    /// <summary>Vencimiento (UTC) del último código enviado; también marca cuándo se puede reenviar.</summary>
    public DateTime? CodigoVerificacionExpira { get; set; }

    /// <summary>Intentos fallidos con el código vigente (máximo 5).</summary>
    public int IntentosVerificacion { get; set; }

    /// <summary>
    /// Va en cada token (claim "sello"). Cambia al cambiar la contraseña, el rol o desactivar la cuenta:
    /// los tokens con el sello anterior dejan de servir.
    /// </summary>
    [MaxLength(40)]
    public string SelloSeguridad { get; set; } = NuevoSello();

    /// <summary>"Olvidé mi contraseña": hash del código vigente (mismas reglas que la verificación).</summary>
    [MaxLength(200)]
    public string? CodigoRecuperacionHash { get; set; }

    public DateTime? CodigoRecuperacionExpira { get; set; }

    public int IntentosRecuperacion { get; set; }

    public static string NuevoSello() => Guid.NewGuid().ToString("N");
}
