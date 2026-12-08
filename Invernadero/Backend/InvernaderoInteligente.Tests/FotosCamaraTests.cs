using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using InvernaderoInteligente.API.Controllers;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Infrastructure.Data;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

public sealed class FotosCamaraTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3, 4, 5];
    private static readonly byte[] Png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 9, 9];

    // Cada prueba usa su propio invernadero (comparten la base de la fábrica)
    private static int _siguiente = 500;
    private static int NuevoInvernadero() => Interlocked.Increment(ref _siguiente);

    private static MultipartFormDataContent Formulario(byte[] imagen, int invernadero, DateTime? fecha = null)
    {
        var form = new MultipartFormDataContent();
        var archivo = new ByteArrayContent(imagen);
        archivo.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        form.Add(archivo, "foto", "foto.jpg");
        form.Add(new StringContent(invernadero.ToString()), "invernaderoId");
        if (fecha is not null)
            form.Add(new StringContent(fecha.Value.ToString("O")), "fechaHora");
        return form;
    }

    private async Task<HttpClient> ClienteConSesion()
    {
        var cliente = api.CreateClient();
        var correo = $"foto-{Guid.NewGuid():N}@x.com";
        await cliente.PostAsJsonAsync("/api/Auth/registro", new { nombre = "Ana", email = correo, password = "secreta123" });
        var sesion = await (await cliente.PostAsJsonAsync("/api/Auth/verificar",
            new { email = correo, codigo = api.Correo.Codigos[correo] })).Content.ReadFromJsonAsync<LoginRespuestaDto>();
        cliente.DefaultRequestHeaders.Authorization = new("Bearer", sesion!.Token);
        return cliente;
    }

    [Fact]
    public async Task LaRaspberrySubeUnaFoto_YLaAppVeLaUltima()
    {
        var inv = NuevoInvernadero();
        var subida = await api.CreateClient().PostAsync("/api/Fotos", Formulario(Jpeg, inv));
        Assert.Equal(HttpStatusCode.Created, subida.StatusCode);

        var app = await ClienteConSesion();
        var ultima = await app.GetFromJsonAsync<FotoCamaraDto>($"/api/Fotos/ultima?invernaderoId={inv}");
        Assert.NotNull(ultima);
        Assert.Equal(Jpeg.Length, ultima.Bytes);

        var imagen = await app.GetAsync($"/api/Fotos/{ultima.Id}/imagen");
        Assert.Equal(HttpStatusCode.OK, imagen.StatusCode);
        Assert.Equal("image/jpeg", imagen.Content.Headers.ContentType?.MediaType);
        Assert.Equal(Jpeg, await imagen.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task SinSesion_NoSePuedenVerLasFotos()
    {
        var cliente = api.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await cliente.GetAsync("/api/Fotos/ultima?invernaderoId=1")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await cliente.GetAsync("/api/Fotos/1/imagen")).StatusCode);
    }

    [Fact]
    public async Task SinFotos_Ultima_Responde404()
    {
        var app = await ClienteConSesion();

        Assert.Equal(HttpStatusCode.NotFound, (await app.GetAsync($"/api/Fotos/ultima?invernaderoId={NuevoInvernadero()}")).StatusCode);
    }

    [Fact]
    public async Task UnArchivoQueNoEsImagen_SeRechaza_AunqueDigaSerJpeg()
    {
        var resp = await api.CreateClient().PostAsync("/api/Fotos", Formulario("no soy una foto"u8.ToArray(), NuevoInvernadero()));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task UnaFotoDeMasDe2Mb_SeRechaza()
    {
        var grande = new byte[FotosController.MaxImagenBytes + 1];
        Jpeg.CopyTo(grande, 0);

        var resp = await api.CreateClient().PostAsync("/api/Fotos", Formulario(grande, NuevoInvernadero()));

        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, resp.StatusCode);
    }

    [Fact]
    public async Task LaImagenVaAlAlmacen_EnLaBaseSoloSusDatos()
    {
        var inv = NuevoInvernadero();
        var subida = await (await api.CreateClient().PostAsync("/api/Fotos", Formulario(Png, inv)))
            .Content.ReadFromJsonAsync<FotoCamaraDto>();

        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        var fila = await db.FotosCamara.SingleAsync(f => f.Id == subida!.Id);
        Assert.Matches(@"^camara/\d{4}/\d{2}/\d{8}T\d{6}-[0-9a-f]{32}\.png$", fila.BlobNombre);
        Assert.Equal(Png.Length, fila.Bytes);
        Assert.Equal(Png, await File.ReadAllBytesAsync(Path.Combine(api.CarpetaFotos, fila.BlobNombre)));
    }

    [Fact]
    public async Task UnaFechaEnElFuturo_NoQuedaComoLaMasReciente()
    {
        var inv = NuevoInvernadero();
        var cliente = api.CreateClient();
        await cliente.PostAsync("/api/Fotos", Formulario(Jpeg, inv, DateTime.UtcNow.AddYears(1)));
        var segunda = await (await cliente.PostAsync("/api/Fotos", Formulario(Png, inv)))
            .Content.ReadFromJsonAsync<FotoCamaraDto>();

        var app = await ClienteConSesion();
        var ultima = await app.GetFromJsonAsync<FotoCamaraDto>($"/api/Fotos/ultima?invernaderoId={inv}");

        Assert.Equal(segunda!.Id, ultima!.Id);
    }

    [Fact]
    public async Task ConApiKeyConfigurada_SubirSinLlaveDa401()
    {
        var conLlave = api.WithWebHostBuilder(b => b.UseSetting("TelemetriaApi:ApiKey", "llave-de-la-raspberry"));
        var cliente = conLlave.CreateClient();

        var sinLlave = await cliente.PostAsync("/api/Fotos", Formulario(Jpeg, NuevoInvernadero()));
        Assert.Equal(HttpStatusCode.Unauthorized, sinLlave.StatusCode);

        cliente.DefaultRequestHeaders.Add("X-Api-Key", "llave-de-la-raspberry");
        var conLaLlave = await cliente.PostAsync("/api/Fotos", Formulario(Jpeg, NuevoInvernadero()));
        Assert.Equal(HttpStatusCode.Created, conLaLlave.StatusCode);
    }

    [Theory]
    [InlineData(new byte[] { 0xFF, 0xD8, 0xFF, 0x00 }, "image/jpeg")]
    [InlineData(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }, "image/png")]
    [InlineData(new byte[] { 0x47, 0x49, 0x46, 0x38 }, null)]
    [InlineData(new byte[] { }, null)]
    public void TipoImagen_SeDecidePorElContenido(byte[] datos, string? esperado)
    {
        Assert.Equal(esperado, FotosController.TipoImagen(datos));
    }
}
