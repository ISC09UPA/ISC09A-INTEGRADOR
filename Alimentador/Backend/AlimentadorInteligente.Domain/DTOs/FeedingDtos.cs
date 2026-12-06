using System.Text.Json.Serialization;

namespace AlimentadorInteligente.Domain.DTOs;

public record FeedRequestDto(int AmountG);

// Lo manda el dispensador (ESP32) cuando sirve comida automáticamente
public record DeviceFeedRequestDto(int PetId, int AmountG);

public record FeedingDto(int Id, int AmountG, string Source, DateTime CreatedAt);

public record TodayStatsDto(int Total, int Count, int Goal);

public record DailyTotalDto(string Day, int Total);

public record OverallStatsDto(long TotalG, int Count, int Auto, int Manual, int AvgPerDay, DateTime? LastFeeding);

public record PetStatsDto(
    TodayStatsDto Today,
    [property: JsonPropertyName("last7")] IReadOnlyList<DailyTotalDto> Last7,
    OverallStatsDto Overall);
