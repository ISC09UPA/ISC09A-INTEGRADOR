namespace AlimentadorInteligente.Domain.Models;

public static class FeedingSource
{
    public const string Auto = "auto";
    public const string Manual = "manual";

    public static bool IsValid(string? value) => value is Auto or Manual;
}

public class Feeding
{
    public int Id { get; set; }
    public int PetId { get; set; }
    public int AmountG { get; set; }
    public string Source { get; set; } = FeedingSource.Manual;
    public DateTime CreatedAt { get; set; }
}

// Resultados de las consultas de estadísticas (los llenan los DAOs)
public record TodayTotals(int Total, int Count);

public record DailyTotal(DateOnly Day, int Total);

public record FeedingSummary(long TotalG, int Count, int Auto, int Manual, int ActiveDays, DateTime? LastFeeding);
