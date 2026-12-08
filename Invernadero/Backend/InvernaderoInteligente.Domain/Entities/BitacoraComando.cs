using System.ComponentModel.DataAnnotations;

namespace InvernaderoInteligente.Domain.Entities;

/// <summary>
/// Un comando que alguien pidió a la Raspberry (botón o voz), se haya ejecutado o no.
/// "estado" no se registra: la app lo consulta cada pocos segundos y solo lee.
/// </summary>
public class BitacoraComando
{
    public int Id { get; set; }

    /// <summary>UTC.</summary>
    public DateTime FechaHora { get; set; }

    public int? UsuarioId { get; set; }

    [MaxLength(80)]
    public string? Usuario { get; set; }

    [MaxLength(20)]
    public string? Rol { get; set; }

    [MaxLength(30)]
    public string Accion { get; set; } = string.Empty;

    /// <summary>Parámetros en forma "clave=valor" separados por coma (ej. "activo=true").</summary>
    [MaxLength(200)]
    public string? Parametros { get; set; }

    /// <summary>"app" (botón) o "voz".</summary>
    [MaxLength(10)]
    public string Origen { get; set; } = OrigenesComando.App;

    /// <summary>Ver <see cref="ResultadosComando"/>.</summary>
    [MaxLength(20)]
    public string Resultado { get; set; } = string.Empty;

    /// <summary>Código que devolvió la Raspberry o la API (200, 403, 409, 429, 503...).</summary>
    public int? Status { get; set; }

    [MaxLength(300)]
    public string? Mensaje { get; set; }
}

public static class OrigenesComando
{
    public const string App = "app";
    public const string Voz = "voz";
}

public static class ResultadosComando
{
    /// <summary>La Raspberry lo ejecutó.</summary>
    public const string Ok = "ok";
    /// <summary>Llegó a la Raspberry pero lo rechazó (ej. ya hay un riego en curso).</summary>
    public const string RechazadoRaspberry = "rechazado_rpi";
    /// <summary>El rol del usuario no lo permite (403).</summary>
    public const string SinPermiso = "sin_permiso";
    /// <summary>Se llegó al máximo de riegos manuales por hora (429).</summary>
    public const string Limite = "limite";
    /// <summary>Hay un paro de emergencia y solo un admin puede reanudar (409).</summary>
    public const string Paro = "paro";
    /// <summary>La Raspberry no está conectada (503).</summary>
    public const string NoDisponible = "no_disponible";
}
