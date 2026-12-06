using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Application.Mappers;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.DTOs;
using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Application.Services;

public class FeedingService(IFeedingDao feedings, IPetDao pets, IDeviceDao devices, IDeviceCommandSender commands)
    : IFeedingService
{
    public async Task<IReadOnlyList<FeedingDto>> GetHistoryAsync(int userId, int petId, string? source, int limit, int offset)
    {
        await GetOwnedAsync(userId, petId);

        var src = FeedingSource.IsValid(source) ? source : null;   // cualquier otro valor = sin filtro
        limit = Math.Clamp(limit, 1, 100);
        offset = Math.Max(offset, 0);

        var rows = await feedings.GetByPetAsync(petId, src, limit, offset);
        return rows.Select(f => f.ToDto()).ToList();
    }

    public async Task<ManualFeedResponseDto> RequestManualFeedAsync(int userId, int petId)
    {
        await GetOwnedAsync(userId, petId);
        var device = await devices.GetByUserAsync(userId)
            ?? throw AppException.BadRequest("Primero vincula tu alimentador en la pestaña Alimentador");
        if (!commands.IsConfigured)
            throw AppException.Unavailable("El servidor no tiene configurada la cola de comandos de Service Bus");

        // La Raspberry recibe la orden, llama a dispensar(manual=True) y reporta el ciclo con este comando_id
        var comandoId = Guid.NewGuid().ToString("N");
        await commands.SendAsync(new DeviceCommandDto(device.Id, "ALIMENTAR", petId, comandoId));

        return new ManualFeedResponseDto(comandoId,
            "Orden enviada al alimentador. El resultado aparecerá en el historial en unos segundos.");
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

    private async Task<Pet> GetOwnedAsync(int userId, int petId)
    {
        var pet = await pets.GetByIdAsync(petId);
        if (pet is null || pet.UserId != userId) throw AppException.NotFound("Mascota no encontrada");
        return pet;
    }
}
