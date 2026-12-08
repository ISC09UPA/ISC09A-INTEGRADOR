using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Services;
using InvernaderoInteligente.Infrastructure.Services.Prediccion;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace InvernaderoInteligente.Tests;

/// <summary>El modelo en ONNX dentro de la API da lo mismo que ML/score.py (joblib) con el mismo historial.</summary>
public sealed class PrediccionLocalTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public static TheoryData<string> Casos()
    {
        var datos = new TheoryData<string>();
        foreach (var caso in LeerParidad().EnumerateArray())
            datos.Add(caso.GetProperty("nombre").GetString()!);
        return datos;
    }

    private static JsonElement LeerParidad() =>
        JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "ModeloPrediccion", "paridad.json"))).RootElement;

    private static DatosDemoPrediccion.Historial Historial(JsonElement peticion)
    {
        static DateTime Fecha(JsonElement e) => DateTime.Parse(e.GetString()!, null,
            System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal);
        return new DatosDemoPrediccion.Historial(
            peticion.GetProperty("lecturas").EnumerateArray()
                .Select(l => new DatosDemoPrediccion.Lectura(l.GetProperty("tipo").GetString()!, l.GetProperty("valor").GetDouble(),
                    Fecha(l.GetProperty("fechaHora")))).ToList(),
            peticion.GetProperty("riegos").EnumerateArray()
                .Select(r => new DatosDemoPrediccion.RiegoDemo(Fecha(r.GetProperty("fechaHoraInicio")), r.GetProperty("volumenMl").GetDouble()))
                .ToList(),
            peticion.GetProperty("mediciones").EnumerateArray()
                .Select(m => new DatosDemoPrediccion.MedicionDemo(Fecha(m.GetProperty("fecha")), m.GetProperty("altura_cm").GetDouble(),
                    (int)m.GetProperty("hojas").GetDouble())).ToList());
    }

    private static ModeloPrediccionLocal Modelo() => new(NullLogger<ModeloPrediccionLocal>.Instance);

    [Theory]
    [MemberData(nameof(Casos))]
    public void DaLoMismoQueScorePy(string nombre)
    {
        var caso = LeerParidad().EnumerateArray().Single(c => c.GetProperty("nombre").GetString() == nombre);
        var esperado = caso.GetProperty("respuesta");
        using var modelo = Modelo();

        var p = modelo.Predecir(Historial(caso.GetProperty("peticion")));

        Assert.Equal(esperado.GetProperty("modeloVersion").GetString(), p.ModeloVersion);
        Assert.Equal(esperado.GetProperty("momentoDatos").GetString(), p.MomentoDatos);
        // Una unidad del redondeo de score.py: los árboles en float32 difieren ~1e-5
        Assert.InRange(p.HorasHastaProximoRiego, esperado.GetProperty("horasHastaProximoRiego").GetDouble() - 0.1,
            esperado.GetProperty("horasHastaProximoRiego").GetDouble() + 0.1);
        Assert.InRange(p.AguaEstimada24hMl, esperado.GetProperty("aguaEstimada24hMl").GetDouble() - 1,
            esperado.GetProperty("aguaEstimada24hMl").GetDouble() + 1);
        Assert.Equal(esperado.GetProperty("crecimientoEstimadoCm").GetDouble(), p.CrecimientoEstimadoCm, 0.011);
        Assert.Equal(esperado.GetProperty("alturaEstimadaCm").GetDouble(), p.AlturaEstimadaCm, 0.11);
        Assert.Equal(esperado.GetProperty("hojasNuevasEstimadas").GetDouble(), p.HojasNuevasEstimadas, 0.11);
        Assert.Equal(esperado.GetProperty("horizonteDias").GetDouble(), p.HorizonteDias);
        Assert.Equal(esperado.GetProperty("umbralSugeridoPct").GetDouble(), p.UmbralSugeridoPct);
        var momento = DateTime.Parse(p.MomentoProximoRiego!);
        var momentoEsperado = DateTime.Parse(esperado.GetProperty("momentoProximoRiego").GetString()!);
        Assert.InRange((momento - momentoEsperado).Duration(), TimeSpan.Zero, TimeSpan.FromSeconds(2));
    }

    [Theory]
    // Mismos resultados que pandas Series.interpolate(limit=6, limit_direction="both")
    [InlineData(new[] { double.NaN, double.NaN, 1, double.NaN, double.NaN, double.NaN, double.NaN, double.NaN, double.NaN,
                        double.NaN, double.NaN, double.NaN, double.NaN, double.NaN, double.NaN, 5, double.NaN },
                new[] { 1, 1, 1, 1.307692, 1.615385, 1.923077, 2.230769, 2.538462, 2.846154, 3.153846, 3.461538,
                        3.769231, 4.076923, 4.384615, 4.692308, 5, 5 })]
    [InlineData(new[] { 1, double.NaN, 3, double.NaN, double.NaN, double.NaN, double.NaN, double.NaN, double.NaN, double.NaN,
                        double.NaN, double.NaN, double.NaN, double.NaN, double.NaN, double.NaN, double.NaN, 4 },
                new[] { 1, 2, 3, 3.066667, 3.133333, 3.2, 3.266667, 3.333333, 3.4, double.NaN, double.NaN, 3.6,
                        3.666667, 3.733333, 3.8, 3.866667, 3.933333, 4 })]
    public void Interpolar_ComoPandas(double[] entrada, double[] esperado)
    {
        var r = VariablesPrediccion.Interpolar(entrada, 6);
        Assert.Equal(esperado.Length, r.Length);
        for (var i = 0; i < r.Length; i++)
            Assert.Equal(esperado[i], Math.Round(r[i], 6));
    }

    [Fact]
    public void SinMediciones_DatosInsuficientes()
    {
        var caso = LeerParidad()[0].GetProperty("peticion");
        var historial = Historial(caso) with { Mediciones = [] };
        using var modelo = Modelo();

        Assert.Throws<DatosInsuficientesException>(() => modelo.Predecir(historial));
    }

    [Fact]
    public void SinArchivosDelModelo_NoEstaDisponible()
    {
        using var modelo = new ModeloPrediccionLocal(NullLogger<ModeloPrediccionLocal>.Instance,
            Path.Combine(Path.GetTempPath(), $"sin-modelo-{Guid.NewGuid():N}"));
        Assert.False(modelo.Disponible);
        Assert.Throws<ServicioIaNoDisponibleException>(() => modelo.Predecir(Historial(LeerParidad()[0].GetProperty("peticion"))));
    }
}

/// <summary>Endpoint de Azure ML si está configurado; si no, o si falla, el modelo local. La respuesta dice cuál.</summary>
public sealed class PrediccionMotorTests : IDisposable
{
    private sealed class AzureMlFalso(Func<HttpResponseMessage> responder) : HttpMessageHandler
    {
        public int Llamadas;
        public string? Autorizacion;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Llamadas++;
            Autorizacion = request.Headers.Authorization?.ToString();
            return Task.FromResult(responder());
        }
    }

    private static HttpResponseMessage RespuestaEndpoint() => new(HttpStatusCode.OK)
    {
        Content = JsonContent.Create(new
        {
            modeloVersion = "1.0.0", momentoDatos = "2026-12-01T10:00:00Z", horasHastaProximoRiego = 5.5,
            momentoProximoRiego = "2026-12-01T15:30:00Z", aguaEstimada24hMl = 120.0, horizonteDias = 7,
            crecimientoEstimadoCm = 1.2, alturaEstimadaCm = 30.1, hojasNuevasEstimadas = 3.0, umbralSugeridoPct = 40.0
        })
    };

    private readonly ApiPruebas _api = new();

    public void Dispose() => _api.Dispose();

    private async Task<HttpClient> Cliente(AzureMlFalso? endpoint = null, string? carpetaModelo = null)
    {
        WebApplicationFactory<Program> fabrica = _api.WithWebHostBuilder(b =>
        {
            if (endpoint is not null)
            {
                b.UseSetting("AzureMl:ScoringUri", "https://invernadero-prediccion.example.inference.ml.azure.com/score");
                b.UseSetting("AzureMl:Key", "llave-de-prueba");
                b.ConfigureTestServices(s => s.AddHttpClient<IPrediccionService, PrediccionService>()
                    .ConfigurePrimaryHttpMessageHandler(() => endpoint));
            }
            if (carpetaModelo is not null)
                b.UseSetting("Prediccion:CarpetaModelo", carpetaModelo);
        });
        var cliente = fabrica.CreateClient();
        await Sesiones.Iniciar(_api, cliente, "visitante");
        return cliente;
    }

    private static Task<HttpResponseMessage> Predecir(HttpClient c) =>
        c.PostAsJsonAsync("/api/Predicciones", new { invernaderoId = 1 });

    [Fact]
    public async Task SinEndpoint_UsaElModeloLocal_ConLaMismaRespuesta()
    {
        var c = await Cliente();

        var resp = await Predecir(c);

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var p = await resp.Content.ReadFromJsonAsync<PrediccionDto>();
        Assert.Equal("local", p!.Motor);
        Assert.Equal("demostracion", p.Fuente); // base vacía: historial de demostración
        Assert.Equal("1.0.0", p.ModeloVersion);
        Assert.NotNull(p.MomentoProximoRiego);
        Assert.InRange(p.UmbralSugeridoPct ?? 0, 30, 50);

        var estado = await c.GetFromJsonAsync<JsonElement>("/api/Predicciones/estado");
        Assert.True(estado.GetProperty("configurado").GetBoolean());
        Assert.Equal("local", estado.GetProperty("motor").GetString());
    }

    [Fact]
    public async Task ConEndpoint_LoUsa()
    {
        var endpoint = new AzureMlFalso(RespuestaEndpoint);
        var c = await Cliente(endpoint);

        var p = await (await Predecir(c)).Content.ReadFromJsonAsync<PrediccionDto>();

        Assert.Equal("endpoint", p!.Motor);
        Assert.Equal(5.5, p.HorasHastaProximoRiego);
        Assert.Equal(1, endpoint.Llamadas);
        Assert.Equal("Bearer llave-de-prueba", endpoint.Autorizacion);
        Assert.Equal("endpoint", (await c.GetFromJsonAsync<JsonElement>("/api/Predicciones/estado")).GetProperty("motor").GetString());
    }

    [Theory]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.NotFound)]       // endpoint borrado
    [InlineData(HttpStatusCode.Unauthorized)]   // llave vieja
    public async Task SiElEndpointFalla_UsaElModeloLocal(HttpStatusCode status)
    {
        var endpoint = new AzureMlFalso(() => new HttpResponseMessage(status));
        var c = await Cliente(endpoint);

        var resp = await Predecir(c);

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("local", (await resp.Content.ReadFromJsonAsync<PrediccionDto>())!.Motor);
        Assert.Equal(1, endpoint.Llamadas);
    }

    [Fact]
    public async Task SiElEndpointNoExiste_UsaElModeloLocal()
    {
        var c = await Cliente(new AzureMlFalso(() => throw new HttpRequestException("No such host is known")));

        Assert.Equal("local", (await (await Predecir(c)).Content.ReadFromJsonAsync<PrediccionDto>())!.Motor);
    }

    [Fact]
    public async Task SiElEndpointDiceQueFaltanDatos_NoSeRepiteLocal()
    {
        var endpoint = new AzureMlFalso(() => new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(new { error = "ValueError: faltan variables" })
        });
        var c = await Cliente(endpoint);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await Predecir(c)).StatusCode);
    }

    [Fact]
    public async Task SinEndpointNiModelo_503()
    {
        var c = await Cliente(carpetaModelo: Path.Combine(Path.GetTempPath(), $"sin-modelo-{Guid.NewGuid():N}"));

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await Predecir(c)).StatusCode);
        Assert.False((await c.GetFromJsonAsync<JsonElement>("/api/Predicciones/estado")).GetProperty("configurado").GetBoolean());
    }
}
