using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// Guarda unos segundos la respuesta del comando "estado" para que varios teléfonos compartan
/// una sola llamada a IoT Hub (cada método directo cuenta en la cuota diaria del hub).
/// Es singleton: la comparten todas las peticiones.
/// </summary>
public sealed class CacheEstadoDispositivo(TimeProvider tiempo, IoTHubOpciones opciones)
{
    private readonly SemaphoreSlim _candado = new(1, 1);
    private Guardado? _guardado;

    // Cambia con cada Invalidar(): una consulta que empezó antes de un comando no se guarda al terminar
    private long _version;

    private TimeSpan Vigencia => TimeSpan.FromSeconds(Math.Max(0, opciones.SegundosCacheEstado));

    public async Task<ResultadoComandoDto> ObtenerAsync(
        Func<CancellationToken, Task<ResultadoComandoDto>> consultar,
        CancellationToken ct = default)
    {
        if (Vigencia == TimeSpan.Zero)
            return await consultar(ct);

        if (Vigente() is { } guardado)
            return guardado.Devolver();

        // Solo una consulta a la vez: las peticiones que llegan mientras tanto reciben su resultado
        await _candado.WaitAsync(ct);
        try
        {
            if (Vigente() is { } recienGuardado)
                return recienGuardado.Devolver();

            var version = Interlocked.Read(ref _version);
            Guardado nuevo;
            try
            {
                nuevo = new Guardado(await consultar(ct), null, tiempo.GetUtcNow() + Vigencia);
            }
            catch (DispositivoNoDisponibleException ex)
            {
                // "Raspberry no conectada" también se guarda: si está apagada, no se insiste en cada petición
                nuevo = new Guardado(null, ex.Message, tiempo.GetUtcNow() + Vigencia);
            }

            if (version == Interlocked.Read(ref _version))
                _guardado = nuevo;
            return nuevo.Devolver();
        }
        finally
        {
            _candado.Release();
        }
    }

    /// <summary>Se llama después de cualquier otro comando: el estado de la Raspberry pudo cambiar.</summary>
    public void Invalidar()
    {
        Interlocked.Increment(ref _version);
        _guardado = null;
    }

    private Guardado? Vigente() =>
        _guardado is { } g && tiempo.GetUtcNow() < g.Expira ? g : null;

    private sealed record Guardado(ResultadoComandoDto? Resultado, string? Error, DateTimeOffset Expira)
    {
        // Excepción nueva en cada petición (no se relanza la misma instancia entre hilos)
        public ResultadoComandoDto Devolver() =>
            Resultado ?? throw new DispositivoNoDisponibleException(Error!);
    }
}

/// <summary>
/// Envoltorio de <see cref="IoTHubComandos"/>: "estado" pasa por <see cref="CacheEstadoDispositivo"/>;
/// los demás comandos van directo a la Raspberry y después invalidan ese caché.
/// </summary>
public sealed class ComandosConCache(IComandosDispositivo interno, CacheEstadoDispositivo cache) : IComandosDispositivo
{
    public const string AccionEstado = "estado";

    public bool Configurado => interno.Configurado;

    public async Task<ResultadoComandoDto> EnviarAsync(ComandoDto comando, CancellationToken ct = default)
    {
        if (comando.Accion == AccionEstado)
            return await cache.ObtenerAsync(token => interno.EnviarAsync(comando, token), ct);

        try
        {
            return await interno.EnviarAsync(comando, ct);
        }
        finally
        {
            // Aunque falle, el comando pudo llegar a la Raspberry: el siguiente "estado" se pregunta de nuevo
            cache.Invalidar();
        }
    }
}
