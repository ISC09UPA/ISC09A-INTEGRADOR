using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Domain.DAOs;

public interface ILevelChangeDao
{
    // Devuelve false si el aviso ya estaba guardado
    Task<bool> AddAsync(LevelChange change);
    Task<IReadOnlyList<LevelChange>> GetByDeviceAsync(string deviceId, int limit);
}
