namespace InvernaderoInteligente.Application.Exceptions;

/// <summary>Custom Vision no está configurado o no respondió. La API la convierte en 503.</summary>
public class ServicioIaNoDisponibleException(string message) : Exception(message);

/// <summary>La imagen no se puede analizar (formato o tamaño). La API la convierte en 400.</summary>
public class ImagenInvalidaException(string message) : Exception(message);

/// <summary>El audio no se pudo procesar (formato no soportado o vacío).</summary>
public class AudioInvalidoException(string message) : Exception(message);
