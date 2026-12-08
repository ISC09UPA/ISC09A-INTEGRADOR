namespace LockerSmart.Application.DTOs;

public record RegistroRequest(string Nombre, string Email, string Password);
public record LoginRequest(string Email, string Password);
public record UsuarioDto(int Id, string Nombre, string Email, string Rol, bool TieneRostro, string? FotoUrl);
/// <summary>
/// <c>Token</c>: token de la operación (en login facial es el token facial de 10 min).
/// <c>TokenSesion</c>: solo en login facial; token normal de 8 h para mantener la sesión
/// de la app (renovable) sin permitir abrir lockers tras vencer el facial.
/// </summary>
public record AuthResponse(string Token, UsuarioDto Usuario, string? TokenSesion = null);
public record FaceLoginResult(AuthResponse? Respuesta, string? Error);
