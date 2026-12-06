using System.Text.Json.Serialization;

namespace AlimentadorInteligente.Domain.DTOs;

// Un ciclo del alimentador tal como lo ve la app
public record FeedingDto(
    int Id,
    int? PetId,
    string Evento,
    int? AmountG,
    string Source,
    string? Especie,
    decimal? Confianza,
    string? NivelDeposito,
    decimal? DepositoPct,
    decimal? PesoPlatoAntesG,
    decimal? PesoPlatoDespuesG,
    string? ImagenUrl,
    DateTime CreatedAt);

// Respuesta de "Servir ahora": la orden quedó en la cola de comandos de la Raspberry
public record ManualFeedResponseDto(string ComandoId, string Mensaje);

public record TodayStatsDto(int Total, int Count, int Goal);

public record DailyTotalDto(string Day, int Total);

public record OverallStatsDto(long TotalG, int Count, int Auto, int Manual, int AvgPerDay, DateTime? LastFeeding);

public record PetStatsDto(
    TodayStatsDto Today,
    [property: JsonPropertyName("last7")] IReadOnlyList<DailyTotalDto> Last7,
    OverallStatsDto Overall);
