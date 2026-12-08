using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Services;

/// <summary>
/// Convierte lo que dijo el usuario ("riega la planta", "apaga el ventilador", "turn on the light"...) en un comando
/// para la Raspberry. Reglas simples por palabras clave (español e inglés), sin acentos ni mayúsculas.
/// </summary>
public static partial class InterpreteComandosVoz
{
    /// <param name="Comando">Lo que se manda a la Raspberry.</param>
    /// <param name="Descripcion">Qué se entendió, en el idioma en que se habló.</param>
    /// <param name="Ingles">true si se habló en inglés (las respuestas van en inglés).</param>
    public sealed record Interpretacion(ComandoDto Comando, string Descripcion, bool Ingles = false);

    /// <summary>
    /// null si el texto no corresponde a ningún comando o si es una negación ("no prendas la luz", "don't water").
    /// <paramref name="locale"/> es el idioma que detectó Azure Speech; sin él se adivina por las palabras.
    /// </summary>
    public static Interpretacion? Interpretar(string? texto, string? locale = null)
    {
        if (string.IsNullOrWhiteSpace(texto))
            return null;
        var t = Normalizar(texto);
        var en = EsIngles(texto, locale);
        Interpretacion Crear(ComandoDto comando, string es, string ingles) => new(comando, en ? ingles : es, en);

        // "deja de regar", "ya no riegues", "stop watering": detener, aunque "ya no riegues" tenga un "no"
        if (DejarDeRegar().IsMatch(t))
            return Crear(new ComandoDto { Accion = "detener_riego" }, "Detener riego", "Stop watering");

        // "no prendas la luz", "don't water": no se ejecuta nada
        if (EsNegacionNormalizada(t))
            return null;

        // Antes que Emergencia: "reanuda después del paro de emergencia" no es otro paro
        if (Reanudar().IsMatch(t))
            return Crear(new ComandoDto { Accion = "modo_auto", Activo = true },
                "Reanudar después del paro de emergencia", "Resume after the emergency stop");

        if (Emergencia().IsMatch(t))
            return Crear(new ComandoDto { Accion = "paro_emergencia" }, "Paro de emergencia", "Emergency stop");

        // Antes que Estado y Riego: "toma una foto del agua" pide una foto
        if (Foto().IsMatch(t))
            return Crear(new ComandoDto { Accion = "tomar_foto" }, "Tomar foto", "Take a photo");

        // Antes que Riego: "¿hay agua?", "is there water?" preguntan, no piden regar
        if (Estado().IsMatch(t))
            return Crear(new ComandoDto { Accion = "estado" }, "Consultar estado", "Check status");

        if (Ventilador().IsMatch(t))
        {
            if (Automatico().IsMatch(t))
                return Crear(new ComandoDto { Accion = "ventilador", Encender = null }, "Ventilador en automático", "Fan on automatic");
            if (Apagar().IsMatch(t))
                return Crear(new ComandoDto { Accion = "ventilador", Encender = false }, "Apagar ventilador", "Turn the fan off");
            return Crear(new ComandoDto { Accion = "ventilador", Encender = true }, "Encender ventilador", "Turn the fan on");
        }

        if (Lampara().IsMatch(t))
        {
            if (Automatico().IsMatch(t))
                return Crear(new ComandoDto { Accion = "lampara", Encender = null }, "Lámpara en automático", "Light on automatic");
            if (Apagar().IsMatch(t))
                return Crear(new ComandoDto { Accion = "lampara", Encender = false }, "Apagar lámpara", "Turn the light off");
            return Crear(new ComandoDto { Accion = "lampara", Encender = true }, "Encender lámpara", "Turn the light on");
        }

        if (Automatico().IsMatch(t))
            return Apagar().IsMatch(t)
                ? Crear(new ComandoDto { Accion = "modo_auto", Activo = false }, "Pausar riego automático", "Pause automatic watering")
                : Crear(new ComandoDto { Accion = "modo_auto", Activo = true }, "Activar riego automático", "Turn on automatic watering");

        if (Riego().IsMatch(t))
        {
            if (Apagar().IsMatch(t) || NoRegar().IsMatch(t))
                return Crear(new ComandoDto { Accion = "detener_riego" }, "Detener riego", "Stop watering");
            // Igual que el botón "Regar 180 mL" de la app
            const int ml = ComandoDto.RiegoManualMlDefecto;
            return Crear(new ComandoDto { Accion = "regar", VolumenMl = ml }, $"Regar {ml} mL", $"Water {ml} mL");
        }

        return null;
    }

    /// <summary>true si es una orden en negativo ("no enciendas el ventilador", "don't water"): no se ejecuta.</summary>
    public static bool EsNegacion(string? texto) =>
        !string.IsNullOrWhiteSpace(texto) && EsNegacionNormalizada(Normalizar(texto)) && !DejarDeRegar().IsMatch(Normalizar(texto));

    /// <summary>Inglés si Azure lo detectó ("en-US"); sin idioma detectado, si el texto tiene palabras en inglés.</summary>
    public static bool EsIngles(string? texto, string? locale) =>
        !string.IsNullOrWhiteSpace(locale)
            ? locale.StartsWith("en", StringComparison.OrdinalIgnoreCase)
            : !string.IsNullOrWhiteSpace(texto) && PareceIngles().IsMatch(Normalizar(texto));

    private static bool EsNegacionNormalizada(string t) => NegacionEs().IsMatch(t) || NegacionEn().IsMatch(t);

    /// <summary>Minúsculas, sin acentos ni signos de puntuación ("don't" queda "don t").</summary>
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

    // Imperativo negativo en español: "no prendas", "no la mojes", "no enciendas" (no cuenta "no hay", "no más")
    [GeneratedRegex(@"\bno (?:(?:le|la|lo|les|los|las|me|te|se|nos) )?(?!mas\b)\w+(?:es|as)\b")]
    private static partial Regex NegacionEs();

    [GeneratedRegex(@"\b(don t|dont|do not|never|no need to)\b")]
    private static partial Regex NegacionEn();

    [GeneratedRegex(@"\b(deja de regar|ya no riegues|stop watering|stop the watering|stop irrigat\w*)\b")]
    private static partial Regex DejarDeRegar();

    [GeneratedRegex(@"\b(the|please|turn|switch|water|watering|irrigate|fan|fans|light|lights|lamp|lamps|status|report|emergency|resume|stop|start|on|off|enable|disable|how|what|is|automatic|plant|tank|take|photo|picture)\b")]
    private static partial Regex PareceIngles();

    [GeneratedRegex(@"\b(reanuda\w*|reactiva\w*|resume|resuming|reactivate|unpause)\b")]
    private static partial Regex Reanudar();

    [GeneratedRegex(@"\b(paro de emergencia|emergencia|para todo|deten todo|apaga todo|emergency|stop everything|stop all|shut everything down|turn everything off|switch everything off)\b")]
    private static partial Regex Emergencia();

    [GeneratedRegex(@"\b(estado|como esta\w*|como va|reporte|lecturas?|informe|nivel|que humedad|cual es la humedad|que temperatura|cuanta agua|cuanta luz|(?:hay|queda\w*|tiene|tienes|tenemos|sobra) (?:\w+ )?agua|status|report|readings?|how is|how s|how are|humidity|moisture|temperature|water level|tank level|how much water|how much light|light level|is there (?:any |enough )?water|any water left|water left)\b")]
    private static partial Regex Estado();

    /// <summary>"toma una foto", "saca foto", "tómale una foto a la planta", "take a photo", "take a picture".</summary>
    [GeneratedRegex(@"\b(?:(?:toma|tomale|tomame|saca|sacale|sacame|tomar|sacar)(?: (?:una|la|otra|un))? (?:foto|fotografia|captura)|(?:take|snap|grab)(?: (?:a|another|the|one))? (?:photo|picture|pic|snapshot))\b")]
    private static partial Regex Foto();

    [GeneratedRegex(@"\b(ventilador|ventilacion|ventila\w*|extractor|fan|fans|ventilation)\b")]
    private static partial Regex Ventilador();

    [GeneratedRegex(@"\b(lampara|lamparas|luz|luces|foco|focos|iluminacion|light|lights|lamp|lamps|bulb)\b")]
    private static partial Regex Lampara();

    [GeneratedRegex(@"\b(automatic\w*|auto)\b")]
    private static partial Regex Automatico();

    [GeneratedRegex(@"\b(apaga\w*|desactiva\w*|deten\w*|detener|parar|pausa\w*|quita\w*|desconecta\w*|cancela\w*|para (el|la|los|las) (riego|bomba|ventilador|ventilacion|agua|modo|luz|luces|lampara|foco)|off|stop\w*|disable\w*|deactivat\w*|paus\w*|cancel\w*|shut\w*)\b")]
    private static partial Regex Apagar();

    [GeneratedRegex(@"\b(rieg\w*|regar|regando|bomba|agua|hidrat\w*|moja\w*|mojar|de beber|sed|water|watering|irrigat\w*|pump)\b")]
    private static partial Regex Riego();

    [GeneratedRegex(@"\b(suficiente|basta|enough)\b")]
    private static partial Regex NoRegar();

    [GeneratedRegex(@"\s+")]
    private static partial Regex Espacios();
}
