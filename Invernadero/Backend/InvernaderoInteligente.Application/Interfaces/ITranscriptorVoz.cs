namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Convierte audio a texto (Azure Speech, fast transcription).</summary>
public interface ITranscriptorVoz
{
    bool Configurado { get; }

    /// <summary>Texto reconocido (vacío si no se entendió nada).</summary>
    Task<string> TranscribirAsync(Stream audio, string nombreArchivo, string contentType, CancellationToken ct = default);
}
