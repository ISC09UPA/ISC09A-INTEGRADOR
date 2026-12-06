using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Domain.DAOs;

public interface IPetDao
{
    Task<IReadOnlyList<Pet>> GetByUserAsync(int userId);
    Task<Pet?> GetByIdAsync(int id);
    Task<int> CreateAsync(Pet pet);
    Task<bool> UpdateAsync(Pet pet);
    Task<bool> DeleteAsync(int id, int userId);
}
