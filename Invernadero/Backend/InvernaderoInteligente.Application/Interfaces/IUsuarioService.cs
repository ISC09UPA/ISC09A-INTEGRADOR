using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

public interface IUsuarioService
{
    /// <summary>Usuario si el correo y la contraseña son correctos y la cuenta está activa; si no, null.</summary>
    Task<UsuarioDto?> ValidarAsync(string email, string password, CancellationToken ct = default);

    Task<UsuarioDto?> ObtenerAsync(int id, CancellationToken ct = default);
    Task<IReadOnlyList<UsuarioDto>> ListarAsync(CancellationToken ct = default);
    Task<UsuarioDto> CrearAsync(CrearUsuarioDto dto, CancellationToken ct = default);

    /// <summary>Alta pública: siempre rol "operador", activo y con alertas. Correo repetido → RegistroDuplicadoException.</summary>
    Task<UsuarioDto> RegistrarAsync(RegistroDto dto, CancellationToken ct = default);

    /// <param name="idSolicitante">El admin que hace el cambio (no puede quitarse el rol ni desactivarse).</param>
    Task<UsuarioDto?> ActualizarAsync(int id, ActualizarUsuarioDto dto, int idSolicitante, CancellationToken ct = default);
    Task<bool> EliminarAsync(int id, int idSolicitante, CancellationToken ct = default);

    /// <summary>Cambia si el usuario recibe alertas por correo; null si no existe o está inactivo.</summary>
    Task<UsuarioDto?> CambiarRecibirAlertasAsync(int id, bool recibirAlertas, CancellationToken ct = default);

    /// <summary>Correos de los usuarios activos que quieren recibir alertas.</summary>
    Task<IReadOnlyList<string>> ObtenerCorreosParaAlertasAsync(CancellationToken ct = default);

    /// <summary>Crea el admin inicial si no existe una cuenta con ese correo.</summary>
    Task AsegurarAdminAsync(string email, string nombre, string password, CancellationToken ct = default);
}

/// <summary>Genera el JWT de una sesión.</summary>
public interface IGeneradorToken
{
    LoginRespuestaDto Generar(UsuarioDto usuario);
}
