using System.Text.RegularExpressions;

namespace InvernaderoInteligente.Application.Seguridad;

/// <summary>
/// Quita datos sensibles de lo que va a los logs: correos completos (k***@gmail.com), tokens (JWT, Bearer,
/// ExponentPushToken) y llaves en cadenas de conexión.
/// </summary>
public static partial class Privacidad
{
    /// <summary>"kevin@gmail.com" → "k***@gmail.com".</summary>
    public static string EnmascararCorreo(string? correo)
    {
        if (string.IsNullOrWhiteSpace(correo)) return string.Empty;
        var arroba = correo.IndexOf('@');
        return arroba <= 0 ? "***" : $"{correo[0]}***{correo[arroba..]}";
    }

    /// <summary>Texto libre (mensajes de excepción, respuestas de servicios) listo para el log.</summary>
    public static string Limpiar(string? texto)
    {
        if (string.IsNullOrEmpty(texto)) return string.Empty;
        texto = Correo().Replace(texto, m => EnmascararCorreo(m.Value));
        texto = TokenPush().Replace(texto, "ExponentPushToken[***]");
        texto = Bearer().Replace(texto, "Bearer ***");
        texto = Jwt().Replace(texto, "***jwt***");
        texto = SecretoEnCadena().Replace(texto, m => $"{m.Groups[1].Value}=***");
        return texto;
    }

    [GeneratedRegex(@"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")]
    private static partial Regex Correo();

    [GeneratedRegex(@"Expo(nent)?PushToken\[[^\]]*\]")]
    private static partial Regex TokenPush();

    [GeneratedRegex(@"Bearer\s+[A-Za-z0-9\-_.=]+", RegexOptions.IgnoreCase)]
    private static partial Regex Bearer();

    [GeneratedRegex(@"eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+")]
    private static partial Regex Jwt();

    [GeneratedRegex(@"(AccountKey|accesskey|SharedAccessKey|Password|Pwd|key)\s*=\s*[^;""'\s]+", RegexOptions.IgnoreCase)]
    private static partial Regex SecretoEnCadena();
}
