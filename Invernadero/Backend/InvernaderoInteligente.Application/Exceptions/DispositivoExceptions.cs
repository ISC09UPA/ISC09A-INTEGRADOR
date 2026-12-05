namespace InvernaderoInteligente.Application.Exceptions;

/// <summary>La Raspberry no está conectada o no contestó a tiempo. La API la convierte en 503.</summary>
public class DispositivoNoDisponibleException(string message) : Exception(message);

/// <summary>Todavía no hay datos suficientes para que el modelo prediga. La API la convierte en 422.</summary>
public class DatosInsuficientesException(string message) : Exception(message);

/// <summary>El comando no se mandó a la Raspberry por una regla de la API (permiso, límite o paro).</summary>
public abstract class ComandoRechazadoException(string message, string codigo) : Exception(message)
{
    /// <summary>Para la app: sin_permiso, limite_riegos o paro_emergencia.</summary>
    public string Codigo { get; } = codigo;
}

/// <summary>El rol del usuario no permite ese comando. La API la convierte en 403.</summary>
public sealed class ComandoSinPermisoException(string message) : ComandoRechazadoException(message, "sin_permiso");

/// <summary>Ya se hicieron los riegos manuales permitidos en la última hora. La API la convierte en 429.</summary>
public sealed class LimiteRiegosException(string message, int segundos) : ComandoRechazadoException(message, "limite_riegos")
{
    /// <summary>Segundos para poder regar de nuevo (Retry-After).</summary>
    public int Segundos { get; } = segundos;
}

/// <summary>Hay un paro de emergencia y el usuario no es admin. La API la convierte en 409.</summary>
public sealed class ParoEmergenciaActivoException(string message) : ComandoRechazadoException(message, "paro_emergencia");

/// <summary>No se pudo guardar o leer la foto en Blob Storage (o no está configurado). La API la convierte en 503.</summary>
public class AlmacenFotosNoDisponibleException(string message, Exception? interna = null) : Exception(message, interna);
