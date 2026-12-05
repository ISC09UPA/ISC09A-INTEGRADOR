using LockerSmart.Application.DTOs;

namespace LockerSmart.Application.Interfaces;

public interface IAuthService
{
    Task<(AuthResponse? Respuesta, string? Error)> RegistrarAsync(
        RegistroRequest r, byte[]? foto = null, string? contentType = null, CancellationToken cancellationToken = default);
    Task<AuthResponse?> LoginAsync(LoginRequest r, CancellationToken cancellationToken = default);
    Task<FaceLoginResult> LoginConRostroAsync(byte[] foto, CancellationToken cancellationToken = default);
    Task<UsuarioDto?> ObtenerAsync(int id);

    /// <summary>
    /// Administrador: liga (o desliga con null) la etiqueta facial de Custom Vision / personId de Azure Face
    /// a un usuario. Devuelve el error o null si se guardó.
    /// </summary>
    Task<string?> AsignarEtiquetaFacialAsync(int usuarioId, string? etiqueta, CancellationToken ct = default);

    /// <summary>Emite un token nuevo (8 h) a partir de una sesión vigente; null si el usuario ya no existe.</summary>
    Task<AuthResponse?> RenovarAsync(int usuarioId, CancellationToken cancellationToken = default);

    /// <summary>Envía un código de 6 dígitos al correo (si existe). No revela si el correo está registrado.</summary>
    Task SolicitarRecuperacionAsync(string email, CancellationToken cancellationToken = default);

    /// <summary>Cambia la contraseña con el código recibido. Devuelve el error o null si se cambió.</summary>
    Task<string?> RestablecerAsync(string email, string codigo, string nuevaPassword, CancellationToken cancellationToken = default);

    /// <summary>Guarda (o borra con null) el token de notificaciones push del usuario.</summary>
    Task<bool> GuardarPushTokenAsync(int usuarioId, string? pushToken, CancellationToken cancellationToken = default);
}
