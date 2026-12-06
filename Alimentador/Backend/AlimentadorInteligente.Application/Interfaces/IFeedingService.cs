using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.Application.Interfaces;

public interface IFeedingService
{
    Task<IReadOnlyList<FeedingDto>> GetHistoryAsync(int userId, int petId, string? source, int limit, int offset);
    Task<FeedingDto> FeedManuallyAsync(int userId, int petId, int amountG);
    Task<PetStatsDto> GetStatsAsync(int userId, int petId);

    // Lo usa el dispensador (no hay usuario logueado, se valida con la clave del dispositivo)
    Task RegisterAutomaticAsync(int petId, int amountG);
}
