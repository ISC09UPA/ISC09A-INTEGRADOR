using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.Application.Interfaces;

public interface IDeviceService
{
    Task<MyDeviceResponseDto> GetMineAsync(int userId);
    Task<DeviceDto> LinkAsync(int userId, LinkDeviceRequestDto request);
    Task UnlinkAsync(int userId);
    Task<IReadOnlyList<FeedingDto>> GetCyclesAsync(int userId, int limit, int offset);
    Task<IReadOnlyList<LevelChangeDto>> GetLevelChangesAsync(int userId, int limit);
}

// Procesa los eventos que manda la Raspberry (Service Bus o POST /api/iot/events)
public interface IDeviceEventService
{
    Task ProcessAsync(DeviceEventDto evento, CancellationToken ct = default);
}

// Se implementa en Infrastructure (cola de comandos de Service Bus)
public interface IDeviceCommandSender
{
    bool IsConfigured { get; }
    Task SendAsync(DeviceCommandDto command, CancellationToken ct = default);
}
