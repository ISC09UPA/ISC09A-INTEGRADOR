namespace InvernaderoInteligente.Application.Exceptions;

/// <summary>
/// Se lanza cuando se intenta guardar una lectura o un riego que ya existe.
/// La API la convierte en 409 Conflict (ver API/Middleware/ManejadorErrores.cs);
/// la Azure Function interpreta el 409 como "ya estaba guardado".
/// </summary>
public class RegistroDuplicadoException(string message) : Exception(message);

/// <summary>La operación no se permite (ej. borrar al último admin o a uno mismo).</summary>
public class OperacionNoPermitidaException(string message) : Exception(message);

/// <summary>Contraseña correcta pero el correo no se ha verificado (la API responde 403).</summary>
public class CorreoNoVerificadoException(string email)
    : Exception("Verifica tu correo: escribe el código de 6 dígitos que te enviamos.")
{
    public string Email { get; } = email;
}

/// <summary>Código de verificación incorrecto, vencido o agotado (la API responde 400).</summary>
public class CodigoVerificacionException(string message) : Exception(message);

/// <summary>La contraseña actual no coincide al cambiarla. La API la convierte en 400 (no 401: no es la sesión).</summary>
public class ContrasenaIncorrectaException(string message) : Exception(message);

/// <summary>Se pidió otro código antes de tiempo (la API responde 429 con Retry-After).</summary>
public class EsperaReenvioException(int segundos)
    : Exception($"Espera {segundos} segundos para pedir otro código.")
{
    public int Segundos { get; } = segundos;
}

/// <summary>No se pudo mandar el correo con el código (la API responde 503).</summary>
public class CorreoNoDisponibleException(string message, Exception? inner = null) : Exception(message, inner);
