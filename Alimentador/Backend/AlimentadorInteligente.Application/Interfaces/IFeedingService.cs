using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.Application.Interfaces;

public interface IFeedingService
{
    Task<IReadOnlyList<FeedingDto>> GetHistoryAsync(int userId, int petId, string? source, int limit, int offset);
    Task<PetStatsDto> GetStatsAsync(int userId, int petId);

    // "Servir ahora": manda la orden ALIMENTAR a la Raspberry del usuario
    Task<ManualFeedResponseDto> RequestManualFeedAsync(int userId, int petId);
}
