namespace AlimentadorInteligente.Application.Exceptions;

// Error de negocio con código HTTP; el middleware de la API lo convierte en { "error": "..." }
public class AppException : Exception
{
    public int StatusCode { get; }

    public AppException(int statusCode, string message) : base(message) => StatusCode = statusCode;

    public static AppException BadRequest(string message) => new(400, message);
    public static AppException Unauthorized(string message) => new(401, message);
    public static AppException NotFound(string message) => new(404, message);
    public static AppException Conflict(string message) => new(409, message);
    public static AppException Unavailable(string message) => new(503, message);
}
