namespace AlimentadorInteligente.Domain.Models;

// Raspberry Pi del alimentador. Id = DEVICE_ID del .env de la Raspberry.
public class Device
{
    public string Id { get; set; } = string.Empty;
    public int? UserId { get; set; }                     // null mientras nadie lo vincule
    public decimal? DepositoPct { get; set; }
    public string? NivelDeposito { get; set; }           // LLENO, MEDIO, BAJO, VACIO
    public decimal? PesoPlatoG { get; set; }
    public DateTime? LastSeenAt { get; set; }
    public DateTime CreatedAt { get; set; }
}

// Niveles del depósito (lógica difusa del script)
public static class DepositLevel
{
    public const string Lleno = "LLENO";
    public const string Medio = "MEDIO";
    public const string Bajo = "BAJO";
    public const string Vacio = "VACIO";

    public static bool IsValid(string? value) => value is Lleno or Medio or Bajo or Vacio;
    public static bool IsAlert(string? value) => value is Bajo or Vacio;
}

// Evento NIVEL_DEPOSITO: el depósito cambió de nivel
public class LevelChange
{
    public int Id { get; set; }
    public string DeviceId { get; set; } = string.Empty;
    public string Nivel { get; set; } = string.Empty;
    public string? NivelAnterior { get; set; }
    public bool Alerta { get; set; }
    public decimal? DepositoPct { get; set; }
    public DateTime CreatedAt { get; set; }
}
