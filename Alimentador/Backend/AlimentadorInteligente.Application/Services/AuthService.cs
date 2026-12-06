using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Application.Mappers;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.DTOs;
using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Application.Services;

public class AuthService(IUserDao users, IPasswordHasher hasher, ITokenService tokens) : IAuthService
{
    public async Task<AuthResponseDto> RegisterAsync(RegisterRequestDto request)
    {
        var name = request.Name?.Trim();
        var email = request.Email?.Trim().ToLowerInvariant();
        var password = request.Password;

        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(email) || string.IsNullOrEmpty(password))
            throw AppException.BadRequest("Faltan datos");
        if (password.Length < 6)
            throw AppException.BadRequest("La contraseña debe tener al menos 6 caracteres");
        if (await users.GetByEmailAsync(email) is not null)
            throw AppException.Conflict("Ese correo ya está registrado");

        var user = new User { Name = name, Email = email, PasswordHash = hasher.Hash(password) };
        user.Id = await users.CreateAsync(user);

        return new AuthResponseDto(tokens.CreateToken(user), user.ToDto());
    }

    public async Task<AuthResponseDto> LoginAsync(LoginRequestDto request)
    {
        var email = request.Email?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(email) || string.IsNullOrEmpty(request.Password))
            throw AppException.BadRequest("Faltan datos");

        var user = await users.GetByEmailAsync(email);
        if (user is null || !hasher.Verify(request.Password, user.PasswordHash))
            throw AppException.Unauthorized("Correo o contraseña incorrectos");

        return new AuthResponseDto(tokens.CreateToken(user), user.ToDto());
    }

    public async Task<UserDto> GetCurrentAsync(int userId)
    {
        var user = await users.GetByIdAsync(userId)
                   ?? throw AppException.Unauthorized("Usuario no existe");
        return user.ToDto();
    }
}
