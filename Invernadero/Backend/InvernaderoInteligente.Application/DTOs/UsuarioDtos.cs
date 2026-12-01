using System.ComponentModel.DataAnnotations;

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
    public DateTime CreadoEn { get; set; }
}

public class LoginRespuestaDto
{
    /// <summary>JWT para el encabezado Authorization: Bearer ...</summary>
    public string Token { get; set; } = string.Empty;
    public DateTime ExpiraEn { get; set; }
    public UsuarioDto Usuario { get; set; } = new();
}

public class CrearUsuarioDto
{
    [Required, MinLength(2), MaxLength(80)]
    public string Nombre { get; set; } = string.Empty;

    [Required, EmailAddress, MaxLength(120)]
    public string Email { get; set; } = string.Empty;

    [Required, MinLength(8), MaxLength(128)]
    public string Password { get; set; } = string.Empty;

    [Required, RegularExpression("^(admin|operador)$", ErrorMessage = "Rol debe ser admin u operador.")]
    public string Rol { get; set; } = "operador";
}

/// <summary>Solo se cambian los campos que se mandan.</summary>
public class ActualizarUsuarioDto
{
    [MinLength(2), MaxLength(80)]
    public string? Nombre { get; set; }

    [RegularExpression("^(admin|operador)$", ErrorMessage = "Rol debe ser admin u operador.")]
    public string? Rol { get; set; }

    public bool? Activo { get; set; }

    [MinLength(8), MaxLength(128)]
    public string? Password { get; set; }
}

/// <summary>El propio usuario activa o desactiva las alertas por correo.</summary>
public class PreferenciaAlertasDto
{
    [Required]
    public bool? RecibirAlertas { get; set; }
}
