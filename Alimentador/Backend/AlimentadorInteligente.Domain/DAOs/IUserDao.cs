using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Domain.DAOs;

public interface IUserDao
{
    Task<User?> GetByIdAsync(int id);
    Task<User?> GetByEmailAsync(string email);
    Task<int> CreateAsync(User user);
}
