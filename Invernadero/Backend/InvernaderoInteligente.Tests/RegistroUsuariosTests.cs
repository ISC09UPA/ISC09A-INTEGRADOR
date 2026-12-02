using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>API real (Development + SQLite en un archivo temporal propio de cada fábrica).</summary>
public sealed class ApiPruebas : WebApplicationFactory<Program>
{
    private readonly string _archivoBd = Path.Combine(Path.GetTempPath(), $"invernadero-pruebas-{Guid.NewGuid():N}.db");

    /// <summary>Alto por defecto para que el límite de login/registro no interfiera con las demás pruebas.</summary>
    public int LimitePorMinuto { get; init; } = 1000;

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Invernadero", $"Data Source={_archivoBd}");
        builder.UseSetting("RateLimit:AuthPorMinuto", LimitePorMinuto.ToString());
        builder.UseSetting("Auth:JwtKey", "llave-de-pruebas-de-al-menos-32-bytes-0123456789");
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { File.Delete(_archivoBd); } catch (IOException) { }
    }
}

public sealed class RegistroUsuariosTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private readonly HttpClient _cliente = api.CreateClient();

    private static string CorreoNuevo() => $"user-{Guid.NewGuid():N}@x.com";

    private Task<HttpResponseMessage> Registrar(object cuerpo) =>
        _cliente.PostAsJsonAsync("/api/Auth/registro", cuerpo);

    [Fact]
    public async Task Registro_Ok_DevuelveSesionComoLogin()
    {
        var correo = CorreoNuevo();
        var resp = await Registrar(new { nombre = "  Ana López ", email = "  " + correo.ToUpperInvariant(), password = "secreta123" });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var sesion = await resp.Content.ReadFromJsonAsync<LoginRespuestaDto>();
        Assert.NotNull(sesion);
        Assert.False(string.IsNullOrWhiteSpace(sesion.Token));
        Assert.True(sesion.ExpiraEn > DateTime.UtcNow);
        Assert.Equal("Ana López", sesion.Usuario.Nombre);
        Assert.Equal(correo, sesion.Usuario.Email); // normalizado en minúsculas
        Assert.Equal("operador", sesion.Usuario.Rol);
        Assert.True(sesion.Usuario.Activo);
        Assert.True(sesion.Usuario.RecibirAlertas);

        // El token sirve para /api/Auth/yo
        using var yo = new HttpRequestMessage(HttpMethod.Get, "/api/Auth/yo");
        yo.Headers.Authorization = new("Bearer", sesion.Token);
        Assert.Equal(HttpStatusCode.OK, (await _cliente.SendAsync(yo)).StatusCode);

        // Y puede iniciar sesión con la contraseña que eligió
        var login = await _cliente.PostAsJsonAsync("/api/Auth/login", new { email = correo, password = "secreta123" });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    [Fact]
    public async Task Registro_CorreoDuplicado_409()
    {
        var correo = CorreoNuevo();
        Assert.Equal(HttpStatusCode.OK, (await Registrar(new { nombre = "Uno", email = correo, password = "secreta123" })).StatusCode);

        var repetido = await Registrar(new { nombre = "Dos", email = correo.ToUpperInvariant(), password = "otra12345" });

        Assert.Equal(HttpStatusCode.Conflict, repetido.StatusCode);
        Assert.Contains("ya está registrado", await repetido.Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("corta")]
    [InlineData("1234567")]
    public async Task Registro_PasswordCorta_400(string password)
    {
        var resp = await Registrar(new { nombre = "Ana", email = CorreoNuevo(), password });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Registro_PasswordMuyLarga_400()
    {
        var resp = await Registrar(new { nombre = "Ana", email = CorreoNuevo(), password = new string('a', 129) });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Theory]
    [InlineData("", "valido@x.com")]
    [InlineData("   ", "valido@x.com")]
    [InlineData("Ana", "no-es-correo")]
    public async Task Registro_DatosInvalidos_400(string nombre, string email)
    {
        var resp = await Registrar(new { nombre, email, password = "secreta123" });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Registro_NombreDeMasDe80_400()
    {
        var resp = await Registrar(new { nombre = new string('n', 81), email = CorreoNuevo(), password = "secreta123" });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Registro_RolSiempreOperador_AunqueMandeAdmin()
    {
        var correo = CorreoNuevo();
        var resp = await Registrar(new { nombre = "Intruso", email = correo, password = "secreta123", rol = "admin", activo = false, recibirAlertas = false });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var sesion = (await resp.Content.ReadFromJsonAsync<LoginRespuestaDto>())!;
        Assert.Equal("operador", sesion.Usuario.Rol);
        Assert.True(sesion.Usuario.Activo);
        Assert.True(sesion.Usuario.RecibirAlertas);

        var claims = new JwtSecurityTokenHandler().ReadJwtToken(sesion.Token).Claims;
        Assert.Equal("operador", claims.First(c => c.Type == "role").Value);

        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        var guardado = await db.Usuarios.AsNoTracking().SingleAsync(u => u.Email == correo);
        Assert.Equal("operador", guardado.Rol);
        Assert.True(guardado.Activo);
        Assert.True(guardado.RecibirAlertas);

        // Y no puede entrar a la gestión de usuarios (solo admin)
        using var lista = new HttpRequestMessage(HttpMethod.Get, "/api/Usuarios");
        lista.Headers.Authorization = new("Bearer", sesion.Token);
        Assert.Equal(HttpStatusCode.Forbidden, (await _cliente.SendAsync(lista)).StatusCode);
    }
}

public sealed class LimiteAuthTests
{
    [Fact]
    public async Task LoginYRegistro_SuperanElLimite_429()
    {
        using var api = new ApiPruebas { LimitePorMinuto = 3 };
        var cliente = api.CreateClient();

        for (var i = 0; i < 3; i++)
        {
            var resp = await cliente.PostAsJsonAsync("/api/Auth/login", new { email = "nadie@x.com", password = "secreta123" });
            Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
        }

        var bloqueado = await cliente.PostAsJsonAsync("/api/Auth/registro", new { nombre = "Ana", email = "ana@x.com", password = "secreta123" });
        Assert.Equal(HttpStatusCode.TooManyRequests, bloqueado.StatusCode);
        Assert.Contains("Demasiados intentos", await bloqueado.Content.ReadAsStringAsync());
    }
}
