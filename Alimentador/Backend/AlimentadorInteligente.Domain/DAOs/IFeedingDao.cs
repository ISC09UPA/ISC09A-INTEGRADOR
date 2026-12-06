using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Domain.DAOs;

public interface IFeedingDao
{
    Task<Feeding> AddAsync(Feeding feeding);
    Task<IReadOnlyList<Feeding>> GetByPetAsync(int petId, string? source, int limit, int offset);
    Task<TodayTotals> GetTodayAsync(int petId);
    Task<IReadOnlyList<DailyTotal>> GetDailyTotalsAsync(int petId, int days);
    Task<FeedingSummary> GetSummaryAsync(int petId);
}
