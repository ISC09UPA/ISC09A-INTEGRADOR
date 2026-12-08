using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InvernaderoInteligente.Application.Seguridad;
using InvernaderoInteligente.Infrastructure.DataAccess;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Hosting;

namespace InvernaderoInteligente.Tests;

/// <summary>Cabeceras de seguridad, contraseñas comunes y datos sensibles fuera de los logs.</summary>
public sealed class EndurecimientoTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    [Theory]
    [InlineData("/salud")]
    [InlineData("/api/Lecturas")]          // 401 también lleva las cabeceras
    [InlineData("/api/Comandos/estado")]
    public async Task CabecerasDeSeguridad_EnTodasLasRespuestas(string ruta)
    {
        var resp = await api.CreateClient().GetAsync(ruta);

        Assert.Equal("nosniff", resp.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("DENY", resp.Headers.GetValues("X-Frame-Options").Single());
        Assert.Equal("no-referrer", resp.Headers.GetValues("Referrer-Policy").Single());
        // En desarrollo no hay HSTS (localhost por http)
        Assert.False(resp.Headers.Contains("Strict-Transport-Security"));
    }

    // ── Contraseñas comunes ───────────────────────────────────────────────

    [Fact]
    public void Lista_TieneLasMilMasUsadas()
    {
        Assert.True(ContrasenasComunes.Cantidad >= 1000);
        Assert.True(ContrasenasComunes.EsComun("12345678"));
        Assert.True(ContrasenasComunes.EsComun("PASSWORD")); // sin distinguir mayúsculas
        Assert.True(ContrasenasComunes.EsComun("invernadero123"));
        Assert.False(ContrasenasComunes.EsComun("secreta123"));
    }

    [Theory]
    [InlineData("12345678")]
    [InlineData("password1")]
    [InlineData("Qwertyuiop")]
    public async Task Registro_ContrasenaComun_400ConMensajeClaro(string password)
    {
        var resp = await api.CreateClient().PostAsJsonAsync("/api/Auth/registro",
            new { nombre = "Ana", email = $"c-{Guid.NewGuid():N}@x.com", password });

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Contains("de las más usadas", await resp.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task CambiarYCrear_TambienRechazanContrasenasComunes()
    {
        var admin = api.CreateClient();
        var id = await Sesiones.Iniciar(api, admin, "admin");

        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PutAsJsonAsync("/api/Usuarios/yo/contrasena", new { actual = Sesiones.Password, nueva = "iloveyou" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await admin.PostAsJsonAsync("/api/Usuarios", new { nombre = "Beto", email = $"b-{Guid.NewGuid():N}@x.com", password = "12345678", rol = "visitante" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest,
            (await api.CreateClient().PostAsJsonAsync("/api/Auth/restablecer-contrasena", new { email = "a@x.com", codigo = "123456", nueva = "password" })).StatusCode);
        Assert.True(id > 0);
    }

    [Theory]
    [InlineData("corta1", true)]
    [InlineData("password123", true)]          // común
    [InlineData("larga-pero-comun?no", false)]
    public void AdminPassword_Debil(string password, bool debil) =>
        Assert.Equal(debil, ContrasenasComunes.EsDebilParaAdmin(password));

    // ── Privacidad en logs ────────────────────────────────────────────────

    [Fact]
    public void Privacidad_EnmascaraCorreosYTokens()
    {
        Assert.Equal("k***@gmail.com", Privacidad.EnmascararCorreo("kevin@gmail.com"));
        var limpio = Privacidad.Limpiar(
            "Ya existe un usuario con el correo ana.lopez@alumnos.upa.edu.mx; token ExponentPushToken[abc123] " +
            "Authorization: Bearer eyJhbGciOi.eyJzdWIiOiIxIn0.firma y AccountKey=secreta;Endpoint=x");

        Assert.Contains("a***@alumnos.upa.edu.mx", limpio);
        Assert.DoesNotContain("ana.lopez", limpio);
        Assert.DoesNotContain("abc123", limpio);
        Assert.DoesNotContain("eyJ", limpio);
        Assert.DoesNotContain("secreta", limpio);
    }

    [Fact]
    public void ExportacionCsv_TieneTope() => Assert.Equal(100_000, LecturaDao.MaxFilasExportacion);

    // ── Validación de entrada ─────────────────────────────────────────────

    [Theory]
    [InlineData("/api/Lecturas?tipo=" + "x")]
    public async Task FiltroDeTextoMuyLargo_400(string inicio)
    {
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "visitante");
        Assert.Equal(HttpStatusCode.BadRequest, (await cliente.GetAsync(inicio + new string('x', 40))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await cliente.GetAsync("/api/Riegos?zona=" + new string('z', 61))).StatusCode);
    }

    [Fact]
    public async Task Prediccion_MasDeCienMediciones_400()
    {
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "visitante");
        var mediciones = Enumerable.Range(0, 101).Select(i => new { fecha = DateTime.UtcNow.Date.AddDays(-i), alturaCm = 10, hojas = 5 });

        var resp = await cliente.PostAsJsonAsync("/api/Predicciones", new { mediciones });

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }
}

/// <summary>La API en Producción: sin OpenAPI/Swagger y con HSTS.</summary>
public sealed class ProduccionTests : IDisposable
{
    private readonly WebApplicationFactory<Program> _api;
    private readonly string _bd = Path.Combine(Path.GetTempPath(), $"invernadero-prod-{Guid.NewGuid():N}.db");

    public ProduccionTests()
    {
        _api = new WebApplicationFactory<Program>().WithWebHostBuilder(b =>
        {
            b.UseEnvironment(Environments.Production);
            b.UseSetting("ConnectionStrings:Invernadero", $"Data Source={_bd}");
            b.UseSetting("TelemetriaApi:ApiKey", "llave-de-la-function-de-pruebas");
            b.UseSetting("Auth:JwtKey", ApiPruebas.LlaveJwt);
            b.UseSetting("Auth:AdminPassword", "Una-clave-de-admin-larga-123");
            // Producción exige SqlServer; en la prueba el DbContext se cambia por SQLite (estas rutas no usan la base)
            b.UseSetting("Database:Provider", "SqlServer");
            b.ConfigureTestServices(s =>
            {
                s.RemoveAll<DbContextOptions<InvernaderoDbContext>>();
                s.AddDbContext<InvernaderoDbContext>(o => o.UseSqlite($"Data Source={_bd}"));
            });
        });
    }

    public void Dispose()
    {
        _api.Dispose();
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { File.Delete(_bd); } catch (IOException) { }
    }

    [Theory]
    [InlineData("/openapi/v1.json")]
    [InlineData("/swagger")]
    [InlineData("/swagger/index.html")]
    public async Task SinOpenApiNiSwagger(string ruta)
    {
        var status = (await _api.CreateClient().GetAsync(ruta)).StatusCode;
        Assert.True(status is HttpStatusCode.NotFound or HttpStatusCode.Unauthorized, $"{ruta} respondió {status}");
    }

    [Fact]
    public async Task ConHstsYCsp()
    {
        var resp = await _api.CreateClient().GetAsync("/api/Comandos/estado");

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("max-age=31536000; includeSubDomains", resp.Headers.GetValues("Strict-Transport-Security").Single());
        Assert.Contains("frame-ancestors 'none'", resp.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Equal(JsonValueKind.Object, (await resp.Content.ReadFromJsonAsync<JsonElement>()).ValueKind);
    }
}

/// <summary>Los correos escapan el HTML de todo lo que escribe un usuario.</summary>
public class CorreosHtmlTests
{
    private const string Malicioso = "<script>alert(1)</script><img src=x onerror=alert(2)>";

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public void CodigoYRecuperacion_EscapanElNombre(bool recuperacion)
    {
        var html = (recuperacion
            ? Infrastructure.Services.PlantillasCorreo.CodigoRecuperacion(Malicioso, "123456", 15)
            : Infrastructure.Services.PlantillasCorreo.CodigoVerificacion(Malicioso, "123456", 15)).Html;
        Assert.DoesNotContain("<script>", html);
        Assert.DoesNotContain("<img", html);
        Assert.Contains("&lt;script&gt;", html);
        Assert.Contains("123456", html);
    }

    [Fact]
    public void Alerta_EscapaTituloYMensaje()
    {
        var html = Infrastructure.Services.PlantillasCorreo.Alerta(
            new Domain.Entities.Alerta { Titulo = Malicioso, Mensaje = Malicioso, Nivel = "critica" }).Html;
        Assert.DoesNotContain("<script>", html);
        Assert.DoesNotContain("<img", html);
    }
}
