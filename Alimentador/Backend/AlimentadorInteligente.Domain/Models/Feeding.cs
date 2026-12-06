namespace AlimentadorInteligente.Domain.Models;

// "modo" del evento de la Raspberry: automatico -> auto, manual -> manual
public static class FeedingSource
{
    public const string Auto = "auto";
    public const string Manual = "manual";

    public static bool IsValid(string? value) => value is Auto or Manual;
}

// Resultado del ciclo (campo "evento" que manda alimentador_inteligente.py)
public static class FeedingResult
{
    public const string Dispensado = "DISPENSADO";
    public const string PlatoLleno = "PLATO_LLENO";
    public const string DepositoBajo = "DEPOSITO_BAJO";
    public const string SinLecturaPlato = "SIN_LECTURA_PLATO";
    public const string SinIdentificacion = "SIN_IDENTIFICACION";
    public const string ErrorCamara = "ERROR_CAMARA";
    public const string ErrorIdentificacion = "ERROR_IDENTIFICACION";

    public static readonly IReadOnlySet<string> All = new HashSet<string>
    {
        "PRUEBA_SIN_DISPENSAR", Dispensado, PlatoLleno, DepositoBajo, SinLecturaPlato, SinIdentificacion, ErrorCamara, ErrorIdentificacion,
    };
}

// Un ciclo del alimentador (haya servido comida o no)
public class Feeding
{
    public int Id { get; set; }
    public int? PetId { get; set; }
    public string? DeviceId { get; set; }
    public string Evento { get; set; } = FeedingResult.Dispensado;
    public int? AmountG { get; set; }                     // peso del plato después - antes
    public string Source { get; set; } = FeedingSource.Manual;
    public string? Especie { get; set; }                  // PERRO, GATO, CONEJO
    public decimal? Confianza { get; set; }               // probabilidad de Custom Vision
    public decimal? DepositoPct { get; set; }
    public string? NivelDeposito { get; set; }
    public decimal? PesoPlatoAntesG { get; set; }
    public decimal? PesoPlatoDespuesG { get; set; }
    public int? DistanciaPresenciaMm { get; set; }
    public string? ImagenUrl { get; set; }
    public DateTime CreatedAt { get; set; }
}

// Resultados de las consultas de estadísticas (los llenan los DAOs). Solo cuentan ciclos DISPENSADO.
public record TodayTotals(int Total, int Count);

public record DailyTotal(DateOnly Day, int Total);

public record FeedingSummary(long TotalG, int Count, int Auto, int Manual, int ActiveDays, DateTime? LastFeeding);
