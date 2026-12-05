using InvernaderoInteligente.Application.DTOs;

namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Predicción de riego y crecimiento con el modelo publicado en Azure ML.</summary>
public interface IPrediccionService
{
    bool Configurado { get; }
    /// <summary>Hay endpoint de Azure ML configurado (si no, solo el modelo local).</summary>
    bool EndpointConfigurado { get; }

    Task<PrediccionDto> PredecirAsync(SolicitarPrediccionDto dto, CancellationToken ct = default);
}

/// <summary>Envía comandos a la Raspberry por IoT Hub (métodos directos).</summary>
public interface IComandosDispositivo
{
    bool Configurado { get; }
    Task<ResultadoComandoDto> EnviarAsync(ComandoDto comando, CancellationToken ct = default);
}
