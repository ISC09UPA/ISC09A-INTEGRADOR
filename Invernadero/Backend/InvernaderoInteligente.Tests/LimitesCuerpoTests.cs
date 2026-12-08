using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Microsoft.AspNetCore.Hosting;

namespace InvernaderoInteligente.Tests;

/// <summary>
/// El límite global de 1 MB no debe romper las fotos: POST /api/Fotos (Raspberry, 2 MB) y
/// POST /api/Diagnosticos (teléfono, 4 MB). Con Kestrel de verdad: TestServer no aplica MaxRequestBodySize.
/// </summary>
public sealed class LimitesCuerpoTests : IDisposable
{
    private const string Llave = "llave-de-la-function-de-pruebas";
    private const int UnoYMedioMb = 1536 * 1024;
    private readonly ApiPruebas _base = new();
    private readonly Microsoft.AspNetCore.Mvc.Testing.WebApplicationFactory<Program> _api;
    private readonly HttpClient _cliente;

    public LimitesCuerpoTests()
    {
        _api = _base.WithWebHostBuilder(b => b.UseSetting("TelemetriaApi:ApiKey", Llave));
        _api.UseKestrel(0);
        _api.StartServer();
        _cliente = _api.CreateClient();
    }

    public void Dispose()
    {
        _api.Dispose();
        _base.Dispose();
    }

    /// <summary>JPEG válido por sus bytes mágicos, relleno hasta el tamaño pedido.</summary>
    private static ByteArrayContent Jpeg(int bytes)
    {
        var datos = new byte[bytes];
        datos[0] = 0xFF; datos[1] = 0xD8; datos[2] = 0xFF; datos[3] = 0xE0;
        var contenido = new ByteArrayContent(datos);
        contenido.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        return contenido;
    }

    private Task<HttpResponseMessage> SubirFotoPi(int bytes)
    {
        var form = new MultipartFormDataContent { { Jpeg(bytes), "foto", "foto.jpg" }, { new StringContent("1"), "invernaderoId" } };
        var peticion = new HttpRequestMessage(HttpMethod.Post, "/api/Fotos") { Content = form };
        peticion.Headers.Add("X-Api-Key", Llave);
        return _cliente.SendAsync(peticion);
    }

    [Fact]
    public async Task FotoDeLaPi_DeMasDe1Mb_SeGuarda()
    {
        Assert.Equal(HttpStatusCode.Created, (await SubirFotoPi(UnoYMedioMb)).StatusCode);
    }

    [Fact]
    public async Task FotoDeLaPi_DeMasDe2Mb_413()
    {
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await SubirFotoPi(2 * 1024 * 1024 + 1)).StatusCode);
    }

    [Fact]
    public async Task DiagnosticoDelTelefono_DeMasDe1Mb_NoSeCortaPorTamano()
    {
        await Sesiones.Iniciar(_base, _cliente, "visitante");
        var form = new MultipartFormDataContent { { Jpeg(UnoYMedioMb), "foto", "planta.jpg" } };

        var resp = await _cliente.PostAsync("/api/Diagnosticos", form);

        // Sin Custom Vision en las pruebas no hay diagnóstico, pero la foto sí pasó el límite de tamaño
        Assert.NotEqual(HttpStatusCode.RequestEntityTooLarge, resp.StatusCode);
        Assert.NotEqual(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task JsonDeMasDe1Mb_413()
    {
        var json = "{\"sensorId\":\"" + new string('x', 1024 * 1024 + 1) + "\"}";
        var peticion = new HttpRequestMessage(HttpMethod.Post, "/api/Lecturas")
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json")
        };
        peticion.Headers.Add("X-Api-Key", Llave);

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, (await _cliente.SendAsync(peticion)).StatusCode);
    }
}
