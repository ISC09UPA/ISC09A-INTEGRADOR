using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>IoT Hub falso: cuenta las llamadas y puede quedarse esperando o fallar.</summary>
public sealed class IoTHubFalso : IComandosDispositivo
{
    private int _llamadas;
    public int Llamadas => _llamadas;
    public List<string> Acciones { get; } = [];

    /// <summary>Los comandos completos (para revisar VolumenMl, Encender...).</summary>
    public List<ComandoDto> Recibidos { get; } = [];
    public bool Desconectada { get; set; }

    /// <summary>Si se asigna, "estado" espera a que la prueba la complete.</summary>
    public TaskCompletionSource? Bloqueo { get; set; }

    public bool Configurado => true;

    public async Task<ResultadoComandoDto> EnviarAsync(ComandoDto comando, CancellationToken ct = default)
    {
        Interlocked.Increment(ref _llamadas);
        lock (Acciones)
        {
            Acciones.Add(comando.Accion);
            Recibidos.Add(comando);
        }
        if (Bloqueo is { } bloqueo && comando.Accion == ComandosConCache.AccionEstado)
            await bloqueo.Task.WaitAsync(ct);
        if (Desconectada)
            throw new DispositivoNoDisponibleException("La Raspberry no está conectada a IoT Hub en este momento.");
        return new ResultadoComandoDto { Accion = comando.Accion, Status = 200 };
    }
}

public class ComandosConCacheTests
{
    private static readonly ComandoDto Estado = new() { Accion = "estado" };
    private static readonly ComandoDto Regar = new() { Accion = "regar" };

    private readonly IoTHubFalso _hub = new();
    private readonly TiempoPruebas _tiempo = new();

    private ComandosConCache Crear(int segundos = 30) =>
        new(_hub, new CacheEstadoDispositivo(_tiempo, new IoTHubOpciones { SegundosCacheEstado = segundos }));

    [Fact]
    public async Task Estado_DentroDeLaVigencia_SoloLlamaUnaVezAIoTHub()
    {
        var comandos = Crear();

        await comandos.EnviarAsync(Estado);
        _tiempo.Adelantar(TimeSpan.FromSeconds(29));
        await comandos.EnviarAsync(Estado);

        Assert.Equal(1, _hub.Llamadas);
    }

    [Fact]
    public async Task Estado_AlVencer_VuelveAPreguntar()
    {
        var comandos = Crear();

        await comandos.EnviarAsync(Estado);
        _tiempo.Adelantar(TimeSpan.FromSeconds(30));
        await comandos.EnviarAsync(Estado);

        Assert.Equal(2, _hub.Llamadas);
    }

    [Fact]
    public async Task VariasPeticionesALaVez_CompartenUnaSolaLlamada()
    {
        var comandos = Crear();
        _hub.Bloqueo = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

        var peticiones = Enumerable.Range(0, 10).Select(_ => comandos.EnviarAsync(Estado)).ToList();
        _hub.Bloqueo.SetResult();
        await Task.WhenAll(peticiones);

        Assert.Equal(1, _hub.Llamadas);
    }

    [Fact]
    public async Task OtroComando_DescartaElEstadoGuardado()
    {
        var comandos = Crear();

        await comandos.EnviarAsync(Estado);
        await comandos.EnviarAsync(Regar);
        await comandos.EnviarAsync(Estado);

        Assert.Equal(["estado", "regar", "estado"], _hub.Acciones);
    }

    [Fact]
    public async Task ComandosQueNoSonEstado_NuncaSeGuardan()
    {
        var comandos = Crear();

        await comandos.EnviarAsync(Regar);
        await comandos.EnviarAsync(Regar);

        Assert.Equal(2, _hub.Llamadas);
    }

    [Fact]
    public async Task RaspberryDesconectada_TambienSeGuardaYCadaPeticionRecibeElError()
    {
        var comandos = Crear();
        _hub.Desconectada = true;

        var primera = await Assert.ThrowsAsync<DispositivoNoDisponibleException>(() => comandos.EnviarAsync(Estado));
        var segunda = await Assert.ThrowsAsync<DispositivoNoDisponibleException>(() => comandos.EnviarAsync(Estado));

        Assert.Equal(1, _hub.Llamadas);
        Assert.Equal(primera.Message, segunda.Message);
        Assert.NotSame(primera, segunda);
    }

    [Fact]
    public async Task EstadoQueEmpezoAntesDeUnComando_NoSeGuarda()
    {
        var comandos = Crear();
        var bloqueo = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        _hub.Bloqueo = bloqueo;

        var estadoViejo = comandos.EnviarAsync(Estado);   // se queda esperando a IoT Hub
        _hub.Bloqueo = null;
        await comandos.EnviarAsync(Regar);                 // mientras tanto, alguien riega
        bloqueo.SetResult();
        await estadoViejo;                                 // su respuesta es de antes del riego

        await comandos.EnviarAsync(Estado);

        // El estado viejo no se guardó: se volvió a preguntar
        Assert.Equal(["estado", "regar", "estado"], _hub.Acciones);
    }

    [Fact]
    public async Task VigenciaCero_DesactivaElCache()
    {
        var comandos = Crear(segundos: 0);

        await comandos.EnviarAsync(Estado);
        await comandos.EnviarAsync(Estado);

        Assert.Equal(2, _hub.Llamadas);
    }
}

/// <summary>Lo que registra Program.cs: el envoltorio con caché y un solo caché para toda la API.</summary>
public sealed class ComandosConCacheRegistroTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    [Fact]
    public void LaApiUsaElEnvoltorioConCache_YElCacheEsCompartido()
    {
        using var peticion1 = api.Services.CreateScope();
        using var peticion2 = api.Services.CreateScope();

        Assert.IsType<ComandosConCache>(peticion1.ServiceProvider.GetRequiredService<IComandosDispositivo>());
        Assert.Same(
            peticion1.ServiceProvider.GetRequiredService<CacheEstadoDispositivo>(),
            peticion2.ServiceProvider.GetRequiredService<CacheEstadoDispositivo>());
    }
}
