using InvernaderoInteligente.Application.Seguridad;
using System.ComponentModel.DataAnnotations;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Application.DTOs;

public class LoginDto
{
    [Required, EmailAddress, MaxLength(120)]
    public string Email { get; set; } = string.Empty;

    [Required, MaxLength(128)]
    public string Password { get; set; } = string.Empty;
}

public class UsuarioDto
{
    public int Id { get; set; }
    public string Nombre { get; set; } = string.Empty;
    public string Email { get; set; } = string.Empty;
    public string Rol { get; set; } = string.Empty;
    public bool Activo { get; set; }
    public bool RecibirAlertas { get; set; }
    public bool EmailVerificado { get; set; }
    public DateTime CreadoEn { get; set; }

    /// <summary>Solo para generar el token (claim "sello"); nunca se manda al cliente.</summary>
    [System.Text.Json.Serialization.JsonIgnore]
    public string SelloSeguridad { get; set; } = string.Empty;
}

public class LoginRespuestaDto
{
    /// <summary>JWT para el encabezado Authorization: Bearer ...</summary>
    public string Token { get; set; } = string.Empty;
    public DateTime ExpiraEn { get; set; }
    public UsuarioDto Usuario { get; set; } = new();
}

/// <summary>Registro público: el rol NO se acepta del cliente (siempre "visitante"; un admin lo sube después).</summary>
public class RegistroDto
{
    [Required(ErrorMessage = "El nombre es obligatorio."),
     MaxLength(80, ErrorMessage = "El nombre admite máximo 80 caracteres.")]
    public string Nombre { get; set; } = string.Empty;

    [Required(ErrorMessage = "El correo es obligatorio."),
     EmailAddress(ErrorMessage = "El correo no es válido."),
     MaxLength(120, ErrorMessage = "El correo admite máximo 120 caracteres.")]
    public string Email { get; set; } = string.Empty;

    [Required(ErrorMessage = "La contraseña es obligatoria."),
     StringLength(128, MinimumLength = 8, ErrorMessage = "La contraseña debe tener entre 8 y 128 caracteres."),
     ContrasenaNoComun]
    public string Password { get; set; } = string.Empty;
}

/// <summary>Respuesta de /registro y /reenviar-codigo: la cuenta espera el código de 6 dígitos.</summary>
public class RegistroPendienteDto
{
    public string Email { get; set; } = string.Empty;
    public DateTime CodigoExpiraEn { get; set; }

    /// <summary>Segundos que faltan para poder pedir otro código.</summary>
    public int ReenviarEnSegundos { get; set; }
    public string Mensaje { get; set; } = string.Empty;
}

public class VerificarCorreoDto
{
    [Required(ErrorMessage = "El correo es obligatorio."),
     EmailAddress(ErrorMessage = "El correo no es válido."),
     MaxLength(120, ErrorMessage = "El correo admite máximo 120 caracteres.")]
    public string Email { get; set; } = string.Empty;

    [Required(ErrorMessage = "El código es obligatorio."),
     RegularExpression("^[0-9]{6}$", ErrorMessage = "El código son 6 dígitos.")]
    public string Codigo { get; set; } = string.Empty;
}

public class ReenviarCodigoDto
{
    [Required(ErrorMessage = "El correo es obligatorio."),
     EmailAddress(ErrorMessage = "El correo no es válido."),
     MaxLength(120, ErrorMessage = "El correo admite máximo 120 caracteres.")]
    public string Email { get; set; } = string.Empty;
}

public class CrearUsuarioDto
{
    [Required, MinLength(2), MaxLength(80)]
    public string Nombre { get; set; } = string.Empty;

    [Required, EmailAddress, MaxLength(120)]
    public string Email { get; set; } = string.Empty;

    [Required, MinLength(8), MaxLength(128), ContrasenaNoComun]
    public string Password { get; set; } = string.Empty;

    [Required, RegularExpression(Roles.Patron, ErrorMessage = "Rol debe ser admin, operador o visitante.")]
    public string Rol { get; set; } = Roles.Operador;
}

/// <summary>Solo se cambian los campos que se mandan.</summary>
public class ActualizarUsuarioDto
{
    [MinLength(2), MaxLength(80)]
    public string? Nombre { get; set; }

    [RegularExpression(Roles.Patron, ErrorMessage = "Rol debe ser admin, operador o visitante.")]
    public string? Rol { get; set; }

    public bool? Activo { get; set; }

    [MinLength(8), MaxLength(128), ContrasenaNoComun]
    public string? Password { get; set; }
}

/// <summary>PUT /api/Usuarios/yo/contrasena: el usuario cambia su contraseña (pide la actual).</summary>
public class CambiarContrasenaDto
{
    [Required(ErrorMessage = "Escribe tu contraseña actual."), MaxLength(128)]
    public string Actual { get; set; } = string.Empty;

    [Required(ErrorMessage = "Escribe la contraseña nueva."),
     StringLength(128, MinimumLength = 8, ErrorMessage = "La contraseña debe tener entre 8 y 128 caracteres."),
     ContrasenaNoComun]
    public string Nueva { get; set; } = string.Empty;
}

/// <summary>POST /api/Auth/olvide-contrasena: manda un código de 6 dígitos al correo (si la cuenta existe).</summary>
public class OlvideContrasenaDto
{
    [Required(ErrorMessage = "El correo es obligatorio."),
     EmailAddress(ErrorMessage = "El correo no es válido."),
     MaxLength(120, ErrorMessage = "El correo admite máximo 120 caracteres.")]
    public string Email { get; set; } = string.Empty;
}

/// <summary>POST /api/Auth/restablecer-contrasena: código del correo + contraseña nueva.</summary>
public class RestablecerContrasenaDto
{
    [Required(ErrorMessage = "El correo es obligatorio."),
     EmailAddress(ErrorMessage = "El correo no es válido."),
     MaxLength(120, ErrorMessage = "El correo admite máximo 120 caracteres.")]
    public string Email { get; set; } = string.Empty;

    [Required(ErrorMessage = "El código es obligatorio."),
     RegularExpression("^[0-9]{6}$", ErrorMessage = "El código son 6 dígitos.")]
    public string Codigo { get; set; } = string.Empty;

    [Required(ErrorMessage = "Escribe la contraseña nueva."),
     StringLength(128, MinimumLength = 8, ErrorMessage = "La contraseña debe tener entre 8 y 128 caracteres."),
     ContrasenaNoComun]
    public string Nueva { get; set; } = string.Empty;
}

/// <summary>Respuesta de /olvide-contrasena: igual exista o no la cuenta (no revela qué correos están registrados).</summary>
public class RecuperacionPendienteDto
{
    public string Mensaje { get; set; } = string.Empty;
    public int ReenviarEnSegundos { get; set; }
}

/// <summary>El propio usuario activa o desactiva las alertas por correo.</summary>
public class PreferenciaAlertasDto
{
    [Required]
    public bool? RecibirAlertas { get; set; }
}
