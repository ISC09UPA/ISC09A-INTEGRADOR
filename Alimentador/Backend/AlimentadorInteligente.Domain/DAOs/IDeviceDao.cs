using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Domain.DAOs;

public interface IDeviceDao
{
    Task<Device?> GetByIdAsync(string id);
    Task<Device?> GetByUserAsync(int userId);
    // Crea el dispositivo si no existe (llega un evento de una Raspberry nueva)
    Task EnsureExistsAsync(string id);
    Task SetOwnerAsync(string id, int? userId);
    // Guarda el último estado reportado; los valores null no borran lo que ya había
    Task UpdateStatusAsync(string id, decimal? depositoPct, string? nivelDeposito, decimal? pesoPlatoG, DateTime seenAt);
}
