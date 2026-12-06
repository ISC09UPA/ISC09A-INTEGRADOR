using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Application.Interfaces;

// Se implementan en Infrastructure
public interface ITokenService
{
    string CreateToken(User user);
}

public interface IPasswordHasher
{
    string Hash(string password);
    bool Verify(string password, string hash);
}
