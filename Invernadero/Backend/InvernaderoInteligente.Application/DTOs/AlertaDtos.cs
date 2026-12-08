using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Application.DTOs;

public class AlertaDto
{
    public int Id { get; set; }
    public int? InvernaderoId { get; set; }
    public string Tipo { get; set; } = string.Empty;
    public string Nivel { get; set; } = string.Empty;
    public string Titulo { get; set; } = string.Empty;
    public string Mensaje { get; set; } = string.Empty;
    public double? Valor { get; set; }
    public DateTime FechaHora { get; set; }
    /// <summary>Leída por el usuario de la sesión.</summary>
    public bool Leida { get; set; }

    /// <summary>true mientras el problema sigue (el episodio no ha terminado).</summary>
    public bool Activa { get; set; }
}

public class FiltroAlertasDto
{
    [Range(1, int.MaxValue)]
    public int? InvernaderoId { get; set; }

    public bool SoloNoLeidas { get; set; }

    [Range(1, 200)]
    public int Limite { get; set; } = 50;
}

/// <summary>POST /api/Dispositivos/push-token/baja: sin sesión (la app lo usa cuando la sesión se cierra por 401).</summary>
public class BajaPushTokenDto
{
    [Required, MaxLength(200), RegularExpression(@"^Expo(nent)?PushToken\[.+\]$",
        ErrorMessage = "El token debe tener el formato ExponentPushToken[...].")]
    public string Token { get; set; } = string.Empty;
}

/// <summary>POST /api/Dispositivos/push-token</summary>
public class RegistrarPushTokenDto
{
    /// <summary>ExponentPushToken[...] que devuelve getExpoPushTokenAsync.</summary>
    [Required, MaxLength(200), RegularExpression(@"^Expo(nent)?PushToken\[.+\]$",
        ErrorMessage = "El token debe tener el formato ExponentPushToken[...].")]
    public string Token { get; set; } = string.Empty;

    [MaxLength(20)]
    public string? Plataforma { get; set; }

    [MaxLength(120)]
    public string? Usuario { get; set; }

    /// <summary>false para dejar de recibir push (al cerrar sesión).</summary>
    public bool Activo { get; set; } = true;
}
