using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>La cola sin conexión de la app reintenta con la misma Idempotency-Key: la operación se hace una sola vez.</summary>
public sealed class IdempotenciaTests : IDisposable
{
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4];

    private sealed class ClasificadorContado : IClasificadorImagenes
    {
        public int Llamadas;
        public bool Falla { get; set; }
        public bool EspeciesConfigurado => true;
        public bool EstadoConfigurado => true;

        public Task<ResultadoClasificacion?> ClasificarEspecieAsync(byte[] imagen, CancellationToken ct = default)
        {
            Interlocked.Increment(ref Llamadas);
            return Falla ? throw new ServicioIaNoDisponibleException("Custom Vision caído")
                : Task.FromResult<ResultadoClasificacion?>(new ResultadoClasificacion("Albahaca", 0.9));
        }

        public Task<ResultadoClasificacion?> ClasificarEstadoAsync(byte[] imagen, CancellationToken ct = default) =>
            Task.FromResult<ResultadoClasificacion?>(new ResultadoClasificacion("sana", 0.9));
    }

    private readonly ApiPruebas _api = new();
    private readonly ClasificadorContado _clasificador = new();

    public void Dispose() => _api.Dispose();

    private async Task<HttpClient> Cliente(string rol = "operador")
    {
        var cliente = _api.WithWebHostBuilder(b => b.ConfigureTestServices(s => s.AddSingleton<IClasificadorImagenes>(_clasificador)))
            .CreateClient();
        await Sesiones.Iniciar(_api, cliente, rol);
        return cliente;
    }

    private static HttpRequestMessage Foto(string? clave)
    {
        var archivo = new ByteArrayContent(Jpeg);
        archivo.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        var peticion = new HttpRequestMessage(HttpMethod.Post, "/api/Diagnosticos")
        {
            Content = new MultipartFormDataContent { { archivo, "foto", "planta.jpg" }, { new StringContent("1"), "invernaderoId" } }
        };
        if (clave is not null)
            peticion.Headers.Add("Idempotency-Key", clave);
        return peticion;
    }

    private async Task<int> ContarDiagnosticos()
    {
        using var scope = _api.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>().Diagnosticos.CountAsync();
    }

    [Fact]
    public async Task MismaLlave_LaFotoSeAnalizaUnaVez_YSeRepiteLaRespuesta()
    {
        var c = await Cliente();
        const string clave = "3f2b8c1e-9a7d-4e6f-b5c4-1d2e3f4a5b6c";

        var primera = await c.SendAsync(Foto(clave));
        var segunda = await c.SendAsync(Foto(clave));

        Assert.Equal(HttpStatusCode.Created, primera.StatusCode);
        Assert.Equal(HttpStatusCode.Created, segunda.StatusCode);
        Assert.True(segunda.Headers.Contains("Idempotent-Replayed"));
        Assert.False(primera.Headers.Contains("Idempotent-Replayed"));
        var a = await primera.Content.ReadFromJsonAsync<DiagnosticoDto>();
        var b = await segunda.Content.ReadFromJsonAsync<DiagnosticoDto>();
        Assert.Equal(a!.Id, b!.Id);
        Assert.Equal(1, _clasificador.Llamadas);
        Assert.Equal(1, await ContarDiagnosticos());
    }

    [Fact]
    public async Task SinLlave_FuncionaComoSiempre()
    {
        var c = await Cliente();

        await c.SendAsync(Foto(null));
        await c.SendAsync(Foto(null));

        Assert.Equal(2, await ContarDiagnosticos());
    }

    [Fact]
    public async Task SiFalla_LaLlaveQuedaLibreParaReintentar()
    {
        var c = await Cliente();
        const string clave = "reintento-0001";
        _clasificador.Falla = true;

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await c.SendAsync(Foto(clave))).StatusCode);

        _clasificador.Falla = false;
        Assert.Equal(HttpStatusCode.Created, (await c.SendAsync(Foto(clave))).StatusCode);
        Assert.Equal(1, await ContarDiagnosticos());
    }

    [Fact]
    public async Task CadaUsuarioTieneSusLlaves()
    {
        const string clave = "misma-llave-0001";

        Assert.Equal(HttpStatusCode.Created, (await (await Cliente()).SendAsync(Foto(clave))).StatusCode);
        Assert.Equal(HttpStatusCode.Created, (await (await Cliente()).SendAsync(Foto(clave))).StatusCode);

        Assert.Equal(2, await ContarDiagnosticos());
    }

    [Fact]
    public async Task LaMismaLlaveEnOtraOperacion_422()
    {
        var c = await Cliente();
        const string clave = "llave-compartida";
        await c.SendAsync(Foto(clave));

        var medicion = new HttpRequestMessage(HttpMethod.Post, "/api/Mediciones")
        {
            Content = JsonContent.Create(new { invernaderoId = 1, alturaCm = 12.5, hojas = 8 })
        };
        medicion.Headers.Add("Idempotency-Key", clave);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await c.SendAsync(medicion)).StatusCode);
    }

    [Theory]
    [InlineData("corta")]
    [InlineData("con espacios y acentos ñ")]
    public async Task LlaveInvalida_400(string clave)
    {
        var c = await Cliente();

        Assert.Equal(HttpStatusCode.BadRequest, (await c.SendAsync(Foto(clave))).StatusCode);
        Assert.Equal(0, _clasificador.Llamadas);
    }

    [Fact]
    public async Task Medicion_MismaLlave_SeRepiteLaRespuesta()
    {
        var c = await Cliente();
        HttpRequestMessage Medicion()
        {
            var m = new HttpRequestMessage(HttpMethod.Post, "/api/Mediciones")
            {
                Content = JsonContent.Create(new { invernaderoId = 1, alturaCm = 12.5, hojas = 8 })
            };
            m.Headers.Add("Idempotency-Key", "medicion-0001");
            return m;
        }

        var primera = await c.SendAsync(Medicion());
        var segunda = await c.SendAsync(Medicion());

        Assert.Equal(HttpStatusCode.OK, primera.StatusCode);
        Assert.Equal(HttpStatusCode.OK, segunda.StatusCode);
        Assert.True(segunda.Headers.Contains("Idempotent-Replayed"));
        Assert.Equal(await primera.Content.ReadAsStringAsync(), await segunda.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task LasLlavesSeOlvidanALos7Dias()
    {
        var c = await Cliente();
        const string clave = "vieja-llave-0001";
        await c.SendAsync(Foto(clave));

        _api.Tiempo.Adelantar(TimeSpan.FromDays(8));
        await c.SendAsync(Foto("otra-llave-0002")); // limpia las viejas

        using var scope = _api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        Assert.False(await db.SolicitudesIdempotentes.AnyAsync(s => s.Clave == clave));
    }
}
