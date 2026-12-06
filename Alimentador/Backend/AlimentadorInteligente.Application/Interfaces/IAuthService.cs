using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.Application.Interfaces;

public interface IAuthService
{
    Task<AuthResponseDto> RegisterAsync(RegisterRequestDto request);
    Task<AuthResponseDto> LoginAsync(LoginRequestDto request);
    Task<UserDto> GetCurrentAsync(int userId);
}
