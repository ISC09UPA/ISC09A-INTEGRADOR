using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Domain.DAOs;

public interface IFeedingDao
{
    // Devuelve false si el ciclo ya estaba guardado (la Raspberry reintenta los eventos pendientes)
    Task<bool> AddAsync(Feeding feeding);
    Task<IReadOnlyList<Feeding>> GetByPetAsync(int petId, string? source, int limit, int offset);
    Task<IReadOnlyList<Feeding>> GetByDeviceAsync(string deviceId, int limit, int offset);
    Task<TodayTotals> GetTodayAsync(int petId);
    Task<IReadOnlyList<DailyTotal>> GetDailyTotalsAsync(int petId, int days);
    Task<FeedingSummary> GetSummaryAsync(int petId);
}
