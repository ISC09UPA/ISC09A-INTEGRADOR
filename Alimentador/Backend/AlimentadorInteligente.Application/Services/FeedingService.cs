using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Application.Mappers;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.DTOs;
using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Application.Services;

public class FeedingService(IFeedingDao feedings, IPetDao pets) : IFeedingService
{
    private const int MaxAmountG = 2000;

    public async Task<IReadOnlyList<FeedingDto>> GetHistoryAsync(int userId, int petId, string? source, int limit, int offset)
    {
        await GetOwnedAsync(userId, petId);

        var src = FeedingSource.IsValid(source) ? source : null;   // cualquier otro valor = sin filtro
        limit = Math.Clamp(limit, 1, 100);
        offset = Math.Max(offset, 0);

        var rows = await feedings.GetByPetAsync(petId, src, limit, offset);
        return rows.Select(f => f.ToDto()).ToList();
    }

    public async Task<FeedingDto> FeedManuallyAsync(int userId, int petId, int amountG)
    {
        await GetOwnedAsync(userId, petId);
        ValidateAmount(amountG);

        // Aquí, además de guardar, se puede avisar al dispensador (MQTT / HTTP al ESP32) para que sirva la comida.
        var saved = await feedings.AddAsync(new Feeding { PetId = petId, AmountG = amountG, Source = FeedingSource.Manual });
        return saved.ToDto();
    }

    public async Task<PetStatsDto> GetStatsAsync(int userId, int petId)
    {
        var pet = await GetOwnedAsync(userId, petId);

        var today = await feedings.GetTodayAsync(petId);
        var daily = (await feedings.GetDailyTotalsAsync(petId, 7)).ToDictionary(d => d.Day, d => d.Total);
        var summary = await feedings.GetSummaryAsync(petId);

        var todayDate = DateOnly.FromDateTime(DateTime.UtcNow);
        var last7 = Enumerable.Range(0, 7)
            .Select(i => todayDate.AddDays(i - 6))
            .Select(d => new DailyTotalDto(d.ToString("yyyy-MM-dd"), daily.GetValueOrDefault(d)))
            .ToList();

        var avg = summary.ActiveDays > 0
            ? (int)Math.Round((double)summary.TotalG / summary.ActiveDays, MidpointRounding.AwayFromZero)
            : 0;

        return new PetStatsDto(
            new TodayStatsDto(today.Total, today.Count, pet.DailyGoalG),
            last7,
            new OverallStatsDto(summary.TotalG, summary.Count, summary.Auto, summary.Manual, avg, summary.LastFeeding));
    }

    public async Task RegisterAutomaticAsync(int petId, int amountG)
    {
        ValidateAmount(amountG);
        if (await pets.GetByIdAsync(petId) is null) throw AppException.NotFound("Mascota no encontrada");

        await feedings.AddAsync(new Feeding { PetId = petId, AmountG = amountG, Source = FeedingSource.Auto });
    }

    private async Task<Pet> GetOwnedAsync(int userId, int petId)
    {
        var pet = await pets.GetByIdAsync(petId);
        if (pet is null || pet.UserId != userId) throw AppException.NotFound("Mascota no encontrada");
        return pet;
    }

    private static void ValidateAmount(int amountG)
    {
        if (amountG <= 0 || amountG > MaxAmountG) throw AppException.BadRequest("Cantidad inválida");
    }
}
