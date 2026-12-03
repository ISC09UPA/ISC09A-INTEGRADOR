using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

public interface IUsuarioService
{
    /// <summary>
    /// Usuario si el correo y la contraseña son correctos y la cuenta está activa; si no, null.
    /// Con la contraseña correcta pero el correo sin verificar lanza CorreoNoVerificadoException.
    /// </summary>
    Task<UsuarioDto?> ValidarAsync(string email, string password, CancellationToken ct = default);

    Task<UsuarioDto?> ObtenerAsync(int id, CancellationToken ct = default);
    Task<IReadOnlyList<UsuarioDto>> ListarAsync(CancellationToken ct = default);
    Task<UsuarioDto> CrearAsync(CrearUsuarioDto dto, CancellationToken ct = default);

    /// <param name="idSolicitante">El admin que hace el cambio (no puede quitarse el rol ni desactivarse).</param>
    Task<UsuarioDto?> ActualizarAsync(int id, ActualizarUsuarioDto dto, int idSolicitante, CancellationToken ct = default);
    Task<bool> EliminarAsync(int id, int idSolicitante, CancellationToken ct = default);

    /// <summary>Cambia si el usuario recibe alertas por correo; null si no existe o está inactivo.</summary>
    Task<UsuarioDto?> CambiarRecibirAlertasAsync(int id, bool recibirAlertas, CancellationToken ct = default);

    /// <summary>Correos de los usuarios activos y verificados que quieren recibir alertas.</summary>
    Task<IReadOnlyList<string>> ObtenerCorreosParaAlertasAsync(CancellationToken ct = default);

    /// <summary>Crea el admin inicial si no existe una cuenta con ese correo.</summary>
    Task AsegurarAdminAsync(string email, string nombre, string password, CancellationToken ct = default);

    /// <summary>
    /// El usuario cambia su contraseña dando la actual. Cambia el sello: sus otras sesiones dejan de servir.
    /// Contraseña actual incorrecta → ContrasenaIncorrectaException (400).
    /// </summary>
    Task<UsuarioDto> CambiarContrasenaAsync(int id, string actual, string nueva, CancellationToken ct = default);
}

/// <summary>"Olvidé mi contraseña" con código de 6 dígitos al correo (mismas reglas que la verificación).</summary>
public interface IRecuperacionService
{
    /// <summary>Manda el código si la cuenta existe, está activa y verificada; responde igual si no existe.</summary>
    Task<RecuperacionPendienteDto> SolicitarAsync(string email, CancellationToken ct = default);

    /// <summary>Código correcto → contraseña nueva, sello nuevo (cierra las demás sesiones) y el usuario para la sesión.</summary>
    Task<UsuarioDto> RestablecerAsync(string email, string codigo, string nueva, CancellationToken ct = default);
}

/// <summary>La API guarda 1 min si cada sesión sigue siendo válida; al cambiar algo del usuario se borra al momento.</summary>
public interface ICacheSesiones
{
    void Invalidar(int usuarioId);
}

/// <summary>Registro público con verificación de correo por código de 6 dígitos.</summary>
public interface IRegistroService
{
    /// <summary>
    /// Crea la cuenta sin verificar (rol "operador") y manda el código. Si el correo ya existe verificado →
    /// RegistroDuplicadoException; si existe sin verificar se actualizan nombre y contraseña y se manda otro código.
    /// </summary>
    Task<RegistroPendienteDto> RegistrarAsync(RegistroDto dto, CancellationToken ct = default);

    /// <summary>Código correcto → marca el correo como verificado y devuelve el usuario (para la sesión).</summary>
    Task<UsuarioDto> VerificarAsync(string email, string codigo, CancellationToken ct = default);

    /// <summary>Manda un código nuevo (máximo 1 por minuto por cuenta).</summary>
    Task<RegistroPendienteDto> ReenviarCodigoAsync(string email, CancellationToken ct = default);

    /// <summary>Borra las cuentas que siguen sin verificar después de 24 h. Devuelve cuántas borró.</summary>
    Task<int> BorrarSinVerificarAsync(CancellationToken ct = default);
}

/// <summary>Manda por correo el código de verificación.</summary>
public interface INotificadorCodigoVerificacion
{
    Task EnviarCodigoAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default);

    /// <summary>Código para restablecer la contraseña ("Olvidé mi contraseña").</summary>
    Task EnviarCodigoRecuperacionAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default);
}

/// <summary>Genera el JWT de una sesión.</summary>
public interface IGeneradorToken
{
    LoginRespuestaDto Generar(UsuarioDto usuario);
}
