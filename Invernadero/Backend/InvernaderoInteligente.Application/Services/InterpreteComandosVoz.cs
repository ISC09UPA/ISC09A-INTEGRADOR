using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Services;

/// <summary>
/// Convierte lo que dijo el usuario ("riega la planta", "apaga el ventilador", "prende la luz"...) en un comando
/// para la Raspberry. Reglas simples por palabras clave, sin acentos ni mayúsculas.
/// </summary>
public static partial class InterpreteComandosVoz
{
    public sealed record Interpretacion(ComandoDto Comando, string Descripcion);

    /// <summary>null si el texto no corresponde a ningún comando conocido.</summary>
    public static Interpretacion? Interpretar(string? texto)
    {
        if (string.IsNullOrWhiteSpace(texto))
            return null;
        var t = Normalizar(texto);

        // Antes que Emergencia: "reanuda después del paro de emergencia" no es otro paro
        if (Reanudar().IsMatch(t))
            return new(new ComandoDto { Accion = "modo_auto", Activo = true }, "Reanudar después del paro de emergencia");

        if (Emergencia().IsMatch(t))
            return new(new ComandoDto { Accion = "paro_emergencia" }, "Paro de emergencia");

        if (Estado().IsMatch(t))
            return new(new ComandoDto { Accion = "estado" }, "Consultar estado");

        if (Ventilador().IsMatch(t))
        {
            if (Automatico().IsMatch(t))
                return new(new ComandoDto { Accion = "ventilador", Encender = null }, "Ventilador en automático");
            if (Apagar().IsMatch(t))
                return new(new ComandoDto { Accion = "ventilador", Encender = false }, "Apagar ventilador");
            return new(new ComandoDto { Accion = "ventilador", Encender = true }, "Encender ventilador");
        }

        if (Lampara().IsMatch(t))
        {
            if (Automatico().IsMatch(t))
                return new(new ComandoDto { Accion = "lampara", Encender = null }, "Lámpara en automático");
            if (Apagar().IsMatch(t))
                return new(new ComandoDto { Accion = "lampara", Encender = false }, "Apagar lámpara");
            return new(new ComandoDto { Accion = "lampara", Encender = true }, "Encender lámpara");
        }

        if (Automatico().IsMatch(t))
            return Apagar().IsMatch(t)
                ? new(new ComandoDto { Accion = "modo_auto", Activo = false }, "Pausar riego automático")
                : new(new ComandoDto { Accion = "modo_auto", Activo = true }, "Activar riego automático");

        if (Riego().IsMatch(t))
            return Apagar().IsMatch(t) || NoRegar().IsMatch(t)
                ? new(new ComandoDto { Accion = "detener_riego" }, "Detener riego")
                : new(new ComandoDto { Accion = "regar" }, "Regar ahora");

        return null;
    }

    /// <summary>Minúsculas, sin acentos ni signos de puntuación.</summary>
    public static string Normalizar(string texto)
    {
        var limpio = new StringBuilder();
        foreach (var c in texto.ToLowerInvariant().Normalize(NormalizationForm.FormD))
        {
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.NonSpacingMark)
                continue;
            limpio.Append(char.IsLetterOrDigit(c) ? c : ' ');
        }
        return Espacios().Replace(limpio.ToString(), " ").Trim();
    }

    [GeneratedRegex(@"\b(reanuda\w*|reactiva\w*)\b")]
    private static partial Regex Reanudar();

    [GeneratedRegex(@"\b(paro de emergencia|emergencia|para todo|deten todo|apaga todo)\b")]
    private static partial Regex Emergencia();

    [GeneratedRegex(@"\b(estado|como esta\w*|como va|reporte|lecturas?|informe|cuanta agua|nivel|que humedad|cual es la humedad|que temperatura)\b")]
    private static partial Regex Estado();

    [GeneratedRegex(@"\b(ventilador|ventilacion|ventila\w*|extractor)\b")]
    private static partial Regex Ventilador();

    [GeneratedRegex(@"\b(lampara|lamparas|luz|luces|foco|focos|iluminacion)\b")]
    private static partial Regex Lampara();

    [GeneratedRegex(@"\bautomatic\w*\b")]
    private static partial Regex Automatico();

    [GeneratedRegex(@"\b(apaga\w*|desactiva\w*|deten\w*|detener|parar|pausa\w*|quita\w*|desconecta\w*|cancela\w*|para (el|la|los|las) (riego|bomba|ventilador|ventilacion|agua|modo|luz|luces|lampara|foco))\b")]
    private static partial Regex Apagar();

    [GeneratedRegex(@"\b(rieg\w*|regar|regando|bomba|agua)\b")]
    private static partial Regex Riego();

    [GeneratedRegex(@"\b(deja de regar|ya no riegues|no riegues|suficiente|basta)\b")]
    private static partial Regex NoRegar();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Espacios();
}
