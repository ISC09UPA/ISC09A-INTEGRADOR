namespace InvernaderoInteligente.Application.Exceptions;

/// <summary>La Raspberry no está conectada o no contestó a tiempo. La API la convierte en 503.</summary>
public class DispositivoNoDisponibleException(string message) : Exception(message);

/// <summary>Todavía no hay datos suficientes para que el modelo prediga. La API la convierte en 422.</summary>
public class DatosInsuficientesException(string message) : Exception(message);
