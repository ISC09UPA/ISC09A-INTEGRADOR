namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Convierte audio a texto (Azure Speech, fast transcription).</summary>
public interface ITranscriptorVoz
{
    bool Configurado { get; }

    /// <summary>Texto reconocido (vacío si no se entendió nada) y el idioma que detectó Azure.</summary>
    Task<TranscripcionVoz> TranscribirAsync(Stream audio, string nombreArchivo, string contentType, CancellationToken ct = default);
}

/// <param name="Texto">Lo que se reconoció (vacío si nada).</param>
/// <param name="Locale">Idioma detectado ("es-MX", "en-US"...); null si Azure no lo dijo.</param>
public sealed record TranscripcionVoz(string Texto, string? Locale);
