using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Azure.Core;
using Azure.Core.Pipeline;
using Azure.Storage.Blobs;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;

namespace InvernaderoInteligente.Tests;

/// <summary>Bloque 9: fotos en Blob (carpeta en pruebas), análisis de la cámara y foto del diagnóstico.</summary>
public sealed class FotosBlobTests : IDisposable
{
    private static readonly byte[] Jpeg = [0xFF, 0xD8, 0xFF, 0xE0, 7, 7, 7, 7];

    private sealed class ClasificadorFalso(bool falla = false, bool configurado = true) : IClasificadorImagenes
    {
        /// <summary>Etiqueta del modelo "estado" (se puede cambiar entre fotos).</summary>
        public string Estado { get; set; } = "mildiu";
        public double Certeza { get; set; } = 0.85;

        public bool EspeciesConfigurado => configurado;
        public bool EstadoConfigurado => configurado;

        public Task<ResultadoClasificacion?> ClasificarEspecieAsync(byte[] imagen, CancellationToken ct = default) =>
            falla ? throw new ServicioIaNoDisponibleException("Custom Vision caído")
                  : Task.FromResult<ResultadoClasificacion?>(new ResultadoClasificacion("Albahaca", 0.9));

        public Task<ResultadoClasificacion?> ClasificarEstadoAsync(byte[] imagen, CancellationToken ct = default) =>
            Task.FromResult<ResultadoClasificacion?>(new ResultadoClasificacion(Estado, Certeza));
    }

    /// <summary>Almacén que siempre falla (Blob caído o sin permiso).</summary>
    private sealed class AlmacenCaido : IAlmacenFotos
    {
        public Task GuardarAsync(string nombre, byte[] contenido, string contentType, CancellationToken ct = default) =>
            throw new AlmacenFotosNoDisponibleException("Blob caído");
        public Task<ArchivoFoto?> LeerAsync(string nombre, CancellationToken ct = default) => Task.FromResult<ArchivoFoto?>(null);
        public Task<int> BorrarAnterioresAsync(DateTimeOffset limite, CancellationToken ct = default) => Task.FromResult(0);
    }

    private readonly ApiPruebas _api = new();

    public void Dispose() => _api.Dispose();

    private WebApplicationFactory<Program> Con(IClasificadorImagenes? clasificador = null, IAlmacenFotos? almacen = null) =>
        _api.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
        {
            if (clasificador is not null)
                s.AddSingleton(clasificador);
            if (almacen is not null)
                s.AddSingleton(almacen);
        }));

    private static MultipartFormDataContent Foto(string campo = "foto")
    {
        var archivo = new ByteArrayContent(Jpeg);
        archivo.Headers.ContentType = new MediaTypeHeaderValue("image/jpeg");
        return new MultipartFormDataContent { { archivo, campo, "foto.jpg" }, { new StringContent("1"), "invernaderoId" } };
    }

    private async Task<List<Domain.Entities.Diagnostico>> Diagnosticos()
    {
        using var scope = _api.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>().Diagnosticos.AsNoTracking().ToListAsync();
    }

    [Fact]
    public async Task FotoDeLaCamara_SeAnaliza_YElDiagnosticoMuestraLaFoto()
    {
        var fabrica = Con(new ClasificadorFalso());

        var subida = await fabrica.CreateClient().PostAsync("/api/Fotos", Foto());

        Assert.Equal(HttpStatusCode.Created, subida.StatusCode);
        var diagnostico = Assert.Single(await Diagnosticos());
        Assert.Equal("camara", diagnostico.Origen);
        Assert.Equal("mildiu", diagnostico.Estado);
        Assert.StartsWith("camara/", diagnostico.FotoBlob);

        var app = fabrica.CreateClient();
        await Sesiones.Iniciar(_api, app, "visitante");
        var dto = await app.GetFromJsonAsync<DiagnosticoDto>($"/api/Diagnosticos/{diagnostico.Id}");
        Assert.True(dto!.TieneFoto);
        var imagen = await app.GetAsync($"/api/Diagnosticos/{diagnostico.Id}/imagen");
        Assert.Equal(HttpStatusCode.OK, imagen.StatusCode);
        Assert.Equal("image/jpeg", imagen.Content.Headers.ContentType?.MediaType);
        Assert.Equal(Jpeg, await imagen.Content.ReadAsByteArrayAsync());
    }

    [Fact]
    public async Task SiCustomVisionFalla_LaFotoSeGuardaIgual()
    {
        var fabrica = Con(new ClasificadorFalso(falla: true));

        Assert.Equal(HttpStatusCode.Created, (await fabrica.CreateClient().PostAsync("/api/Fotos", Foto())).StatusCode);

        Assert.Empty(await Diagnosticos());
        var app = fabrica.CreateClient();
        await Sesiones.Iniciar(_api, app, "visitante");
        var ultima = await app.GetFromJsonAsync<FotoCamaraDto>("/api/Fotos/ultima?invernaderoId=1");
        Assert.Equal(HttpStatusCode.OK, (await app.GetAsync($"/api/Fotos/{ultima!.Id}/imagen")).StatusCode);
    }

    [Fact]
    public async Task SinCustomVision_LaFotoSeGuarda_SinDiagnostico()
    {
        var fabrica = Con(new ClasificadorFalso(configurado: false));

        Assert.Equal(HttpStatusCode.Created, (await fabrica.CreateClient().PostAsync("/api/Fotos", Foto())).StatusCode);
        Assert.Empty(await Diagnosticos());
    }

    [Fact]
    public async Task SiBlobFalla_LaCamaraRecibe503_YNoQuedaFila()
    {
        var fabrica = Con(new ClasificadorFalso(), new AlmacenCaido());

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await fabrica.CreateClient().PostAsync("/api/Fotos", Foto())).StatusCode);

        using var scope = _api.Services.CreateScope();
        Assert.Equal(0, await scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>().FotosCamara.CountAsync());
        Assert.Empty(await Diagnosticos());
    }

    [Fact]
    public async Task FotoDelTelefono_TambienSeGuarda_YSeVeConSesion()
    {
        var app = Con(new ClasificadorFalso()).CreateClient();
        await Sesiones.Iniciar(_api, app, "visitante");

        var creado = await (await app.PostAsync("/api/Diagnosticos", Foto())).Content.ReadFromJsonAsync<DiagnosticoDto>();

        Assert.True(creado!.TieneFoto);
        Assert.StartsWith("app/", (await Diagnosticos()).Single().FotoBlob);
        Assert.Equal(Jpeg, await app.GetByteArrayAsync($"/api/Diagnosticos/{creado.Id}/imagen"));

        var sinSesion = _api.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await sinSesion.GetAsync($"/api/Diagnosticos/{creado.Id}/imagen")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await app.GetAsync("/api/Diagnosticos/99999/imagen")).StatusCode);
    }

    [Fact]
    public async Task FotoDelTelefono_SiBlobFalla_ElDiagnosticoSeGuardaSinFoto()
    {
        var app = Con(new ClasificadorFalso(), new AlmacenCaido()).CreateClient();
        await Sesiones.Iniciar(_api, app, "visitante");

        var resp = await app.PostAsync("/api/Diagnosticos", Foto());

        Assert.Equal(HttpStatusCode.Created, resp.StatusCode);
        var creado = await resp.Content.ReadFromJsonAsync<DiagnosticoDto>();
        Assert.False(creado!.TieneFoto);
        Assert.Equal(HttpStatusCode.NotFound, (await app.GetAsync($"/api/Diagnosticos/{creado.Id}/imagen")).StatusCode);
    }

    [Fact]
    public async Task Limpieza_BorraLasFotosDeMasDe30Dias_YConservaElDiagnostico()
    {
        var fabrica = Con(new ClasificadorFalso());
        var pi = fabrica.CreateClient();
        await pi.PostAsync("/api/Fotos", Foto());       // vieja
        _api.Tiempo.Adelantar(TimeSpan.FromDays(31));
        await pi.PostAsync("/api/Fotos", Foto());       // reciente

        using var scope = fabrica.Services.CreateScope();
        var resultado = await scope.ServiceProvider.GetRequiredService<LimpiezaFotosService>().LimpiarAsync();

        Assert.Equal(new LimpiezaFotosService.Resultado(1, 1, 1), resultado);
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        var reciente = await db.FotosCamara.SingleAsync();
        Assert.True(File.Exists(Path.Combine(_api.CarpetaFotos, reciente.BlobNombre)));
        Assert.Single(Directory.GetFiles(_api.CarpetaFotos, "*", SearchOption.AllDirectories));
        var diagnosticos = await db.Diagnosticos.AsNoTracking().OrderBy(d => d.Id).ToListAsync();
        Assert.Equal(2, diagnosticos.Count);
        Assert.Null(diagnosticos[0].FotoBlob);
        Assert.NotNull(diagnosticos[1].FotoBlob);
    }

    private async Task<List<Domain.Entities.Alerta>> AlertasEnfermedad()
    {
        using var scope = _api.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>().Alertas.AsNoTracking()
            .Where(a => a.Tipo == "enfermedad_detectada").OrderBy(a => a.Id).ToListAsync();
    }

    [Fact]
    public async Task EnfermedadDeLaCamara_UnaAlertaCriticaPorEpisodio_YSeCierraCuandoSaleSana()
    {
        var clasificador = new ClasificadorFalso();
        var pi = Con(clasificador).CreateClient();

        await pi.PostAsync("/api/Fotos", Foto());          // mildiu → crítico: abre el episodio
        await pi.PostAsync("/api/Fotos", Foto());          // sigue enfermo: no se repite
        var abierta = Assert.Single(await AlertasEnfermedad());
        Assert.Equal("critica", abierta.Nivel);
        Assert.Null(abierta.ResueltaEn);
        Assert.Contains("mildiu", abierta.Mensaje);

        clasificador.Certeza = 0.3;                         // la IA no está segura: no cierra
        clasificador.Estado = "sana";
        await pi.PostAsync("/api/Fotos", Foto());
        Assert.Null(Assert.Single(await AlertasEnfermedad()).ResueltaEn);

        clasificador.Certeza = 0.9;                         // sana de verdad: cierra
        await pi.PostAsync("/api/Fotos", Foto());
        Assert.NotNull(Assert.Single(await AlertasEnfermedad()).ResueltaEn);

        clasificador.Estado = "roya";                       // vuelve a enfermar: episodio nuevo
        await pi.PostAsync("/api/Fotos", Foto());
        var alertas = await AlertasEnfermedad();
        Assert.Equal(2, alertas.Count);
        Assert.Null(alertas[1].ResueltaEn);
    }

    [Fact]
    public async Task FotoDelTelefono_ConEnfermedad_NoGeneraAlerta()
    {
        var app = Con(new ClasificadorFalso()).CreateClient();
        await Sesiones.Iniciar(_api, app, "visitante");

        var creado = await (await app.PostAsync("/api/Diagnosticos", Foto())).Content.ReadFromJsonAsync<DiagnosticoDto>();

        Assert.Equal("critico", creado!.Nivel);
        Assert.Empty(await AlertasEnfermedad());
    }

    [Theory]
    [InlineData("sana", 0.9, true)]
    [InlineData("Sana", 0.5, true)]
    [InlineData("sana", 0.49, false)]
    [InlineData("mildiu", 0.99, false)]
    [InlineData(null, 0.9, false)]
    public void EsSana_PideEtiquetaYCerteza(string? estado, double certeza, bool esperado) =>
        Assert.Equal(esperado, DiagnosticoService.EsSana(estado, certeza));

    [Fact]
    public void DiasDeRetencion_SeConfiguran()
    {
        var opciones = _api.WithWebHostBuilder(b => b.UseSetting("Fotos:DiasRetencion", "7"))
            .Services.GetRequiredService<FotosOpciones>();
        Assert.Equal(7, opciones.DiasRetencion);
        Assert.Equal(30, new FotosOpciones().DiasRetencion);
    }
}

/// <summary>Blob Storage de verdad (SDK) contra un servidor falso: entra con token de la identidad, nunca con llave.</summary>
public sealed class BlobAlmacenFotosTests
{
    private sealed class BlobFalso : HttpMessageHandler
    {
        public List<HttpRequestMessage> Peticiones { get; } = [];
        public Dictionary<string, byte[]> Cuerpos { get; } = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
        {
            Peticiones.Add(request);
            if (request.Method == HttpMethod.Put)
            {
                Cuerpos[request.RequestUri!.AbsolutePath] = await request.Content!.ReadAsByteArrayAsync(ct);
                return new HttpResponseMessage(HttpStatusCode.Created);
            }
            var noExiste = new HttpResponseMessage(HttpStatusCode.NotFound);
            noExiste.Headers.Add("x-ms-error-code", "BlobNotFound");
            return noExiste;
        }
    }

    private sealed class TokenFalso : TokenCredential
    {
        public override AccessToken GetToken(TokenRequestContext contexto, CancellationToken ct) =>
            new("token-de-la-identidad", DateTimeOffset.UtcNow.AddHours(1));
        public override ValueTask<AccessToken> GetTokenAsync(TokenRequestContext contexto, CancellationToken ct) =>
            ValueTask.FromResult(GetToken(contexto, ct));
    }

    private static (BlobAlmacenFotos Almacen, BlobFalso Servidor) Crear()
    {
        var servidor = new BlobFalso();
        var opciones = new BlobClientOptions { Transport = new HttpClientTransport(new HttpClient(servidor)) };
        opciones.Retry.MaxRetries = 0;
        var almacen = new BlobAlmacenFotos(new FotosOpciones { BlobUrl = "https://stinvernaderokevin.blob.core.windows.net" },
            NullLogger<BlobAlmacenFotos>.Instance, new TokenFalso(), opciones);
        return (almacen, servidor);
    }

    [Fact]
    public async Task SubeAlContenedorPrivado_ConTokenDeLaIdentidad_SinLlaves()
    {
        var (almacen, servidor) = Crear();

        await almacen.GuardarAsync("camara/2026/12/x.jpg", [1, 2, 3], "image/jpeg");

        var put = Assert.Single(servidor.Peticiones);
        Assert.Equal(HttpMethod.Put, put.Method);
        Assert.Equal("/fotos/camara/2026/12/x.jpg", put.RequestUri!.AbsolutePath);
        Assert.Equal("Bearer", put.Headers.Authorization?.Scheme);
        Assert.Equal("token-de-la-identidad", put.Headers.Authorization?.Parameter);
        Assert.DoesNotContain("sig=", put.RequestUri.Query); // sin SAS
        Assert.Equal([1, 2, 3], servidor.Cuerpos["/fotos/camara/2026/12/x.jpg"]);
    }

    [Fact]
    public async Task FotoQueYaNoExiste_DevuelveNull() =>
        Assert.Null(await Crear().Almacen.LeerAsync("camara/2026/01/borrada.jpg"));
}
