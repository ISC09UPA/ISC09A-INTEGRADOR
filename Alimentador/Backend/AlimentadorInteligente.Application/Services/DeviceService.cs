using System.Text.RegularExpressions;
using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Application.Mappers;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.Application.Services;

// El usuario vincula su Raspberry escribiendo el DEVICE_ID que tiene en el .env
public partial class DeviceService(IDeviceDao devices, IFeedingDao feedings, ILevelChangeDao levels) : IDeviceService
{
    [GeneratedRegex("^[A-Za-z0-9._-]{1,64}$")]
    private static partial Regex DeviceIdRegex();

    public static bool IsValidDeviceId(string? id) => id is not null && DeviceIdRegex().IsMatch(id);

    public async Task<MyDeviceResponseDto> GetMineAsync(int userId)
        => new((await devices.GetByUserAsync(userId))?.ToDto());

    public async Task<DeviceDto> LinkAsync(int userId, LinkDeviceRequestDto request)
    {
        var id = request.DeviceId?.Trim();
        if (!IsValidDeviceId(id))
            throw AppException.BadRequest("ID inválido: usa el DEVICE_ID del .env de la Raspberry (ej. alimentador-01)");

        var mine = await devices.GetByUserAsync(userId);
        if (mine is not null && mine.Id != id)
            throw AppException.Conflict($"Ya tienes vinculado el alimentador {mine.Id}. Desvincúlalo primero.");

        await devices.EnsureExistsAsync(id!);
        var device = await devices.GetByIdAsync(id!) ?? throw AppException.NotFound("Alimentador no encontrado");
        if (device.UserId is not null && device.UserId != userId)
            throw AppException.Conflict("Ese alimentador ya está vinculado a otra cuenta");

        if (device.UserId is null)
        {
            await devices.SetOwnerAsync(device.Id, userId);
            device.UserId = userId;
        }
        return device.ToDto();
    }

    public async Task UnlinkAsync(int userId)
    {
        var mine = await devices.GetByUserAsync(userId) ?? throw AppException.NotFound("No tienes un alimentador vinculado");
        await devices.SetOwnerAsync(mine.Id, null);
    }

    public async Task<IReadOnlyList<FeedingDto>> GetCyclesAsync(int userId, int limit, int offset)
    {
        var mine = await devices.GetByUserAsync(userId);
        if (mine is null) return [];
        var rows = await feedings.GetByDeviceAsync(mine.Id, Math.Clamp(limit, 1, 100), Math.Max(offset, 0));
        return rows.Select(f => f.ToDto()).ToList();
    }

    public async Task<IReadOnlyList<LevelChangeDto>> GetLevelChangesAsync(int userId, int limit)
    {
        var mine = await devices.GetByUserAsync(userId);
        if (mine is null) return [];
        var rows = await levels.GetByDeviceAsync(mine.Id, Math.Clamp(limit, 1, 100));
        return rows.Select(l => l.ToDto()).ToList();
    }
}
