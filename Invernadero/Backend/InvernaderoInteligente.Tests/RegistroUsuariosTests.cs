using System.Collections.Concurrent;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>Reloj que las pruebas pueden adelantar.</summary>
public sealed class TiempoPruebas : TimeProvider
{
    private DateTimeOffset _ahora = DateTimeOffset.UtcNow;
    public override DateTimeOffset GetUtcNow() => _ahora;
    public void Adelantar(TimeSpan cuanto) => _ahora += cuanto;

    /// <summary>Para pruebas que dependen de la hora del día (no del reloj real).</summary>
    public void Fijar(DateTimeOffset momento) => _ahora = momento;
}

/// <summary>Guarda el último código enviado a cada correo (en vez de mandarlo por ACS).</summary>
public sealed class CorreoPruebas : INotificadorCodigoVerificacion
{
    public ConcurrentDictionary<string, string> Codigos { get; } = new();
    public int Enviados;
    public bool Fallar { get; set; }

    public Task EnviarCodigoAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default)
    {
        if (Fallar)
            throw new InvalidOperationException("ACS caído (prueba)");
        Codigos[email] = codigo;
        Interlocked.Increment(ref Enviados);
        return Task.CompletedTask;
    }

    /// <summary>Último código de "olvidé mi contraseña" de cada correo.</summary>
    public ConcurrentDictionary<string, string> CodigosRecuperacion { get; } = new();
    public int EnviadosRecuperacion;

    public Task EnviarCodigoRecuperacionAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default)
    {
        if (Fallar)
            throw new InvalidOperationException("ACS caído (prueba)");
        CodigosRecuperacion[email] = codigo;
        Interlocked.Increment(ref EnviadosRecuperacion);
        return Task.CompletedTask;
    }
}

/// <summary>API real (Development + SQLite en un archivo temporal propio de cada fábrica).</summary>
public sealed class ApiPruebas : WebApplicationFactory<Program>
{
    private readonly string _archivoBd = Path.Combine(Path.GetTempPath(), $"invernadero-pruebas-{Guid.NewGuid():N}.db");

    /// <summary>Carpeta propia donde quedan las fotos (en vez de Blob Storage).</summary>
    public string CarpetaFotos { get; } = Path.Combine(Path.GetTempPath(), $"invernadero-fotos-{Guid.NewGuid():N}");

    /// <summary>Alto por defecto para que el límite de login/registro no interfiera con las demás pruebas.</summary>
    public int LimitePorMinuto { get; init; } = 1000;

    /// <summary>Alto por defecto para que el límite de riegos manuales no interfiera con las demás pruebas.</summary>
    public int MaxRiegosPorHora { get; init; } = 1000;

    /// <summary>
    /// Alto por defecto para que el límite de riegos manuales por día no interfiera con las demás pruebas;
    /// null = el valor por defecto de la API (2).
    /// </summary>
    public int? MaxRiegosPorDia { get; init; } = 1000;

    /// <summary>Alto por defecto: el límite por usuario de lo que gasta Azure no debe interferir con las demás pruebas.</summary>
    public int AzurePorMinuto { get; init; } = 1000;

    /// <summary>Llave falsa, solo para las pruebas (no es de ningún ambiente).</summary>
    public const string LlaveJwt = "llave-de-pruebas-de-al-menos-32-bytes-0123456789"; // gitleaks:allow

    public TiempoPruebas Tiempo { get; } = new();
    public CorreoPruebas Correo { get; } = new();

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Development");
        builder.UseSetting("ConnectionStrings:Invernadero", $"Data Source={_archivoBd}");
        builder.UseSetting("RateLimit:AuthPorMinuto", LimitePorMinuto.ToString());
        builder.UseSetting("Comandos:MaxRiegosManualesPorHora", MaxRiegosPorHora.ToString());
        if (MaxRiegosPorDia is { } porDia)
            builder.UseSetting("Riego:MaxManualesPorDia", porDia.ToString());
        builder.UseSetting("RateLimit:AzurePorMinuto", AzurePorMinuto.ToString());
        builder.UseSetting("Auth:JwtKey", LlaveJwt);
        builder.UseSetting("Fotos:CarpetaLocal", CarpetaFotos);
        builder.ConfigureTestServices(s =>
        {
            s.AddSingleton<TimeProvider>(Tiempo);
            s.AddSingleton<INotificadorCodigoVerificacion>(Correo);
        });
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        try { File.Delete(_archivoBd); } catch (IOException) { }
        try { Directory.Delete(CarpetaFotos, recursive: true); } catch (IOException) { }
    }
}

public sealed class RegistroUsuariosTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private const string Password = "secreta123";
    private readonly HttpClient _cliente = api.CreateClient();

    private static string CorreoNuevo() => $"user-{Guid.NewGuid():N}@x.com";

    private Task<HttpResponseMessage> Registrar(object cuerpo) =>
        _cliente.PostAsJsonAsync("/api/Auth/registro", cuerpo);

    private Task<HttpResponseMessage> Verificar(string email, string codigo) =>
        _cliente.PostAsJsonAsync("/api/Auth/verificar", new { email, codigo });

    private Task<HttpResponseMessage> Reenviar(string email) =>
        _cliente.PostAsJsonAsync("/api/Auth/reenviar-codigo", new { email });

    private Task<HttpResponseMessage> Login(string email, string password = Password) =>
        _cliente.PostAsJsonAsync("/api/Auth/login", new { email, password });

    private static string OtroCodigo(string codigo) => ((int.Parse(codigo) + 1) % 1_000_000).ToString("D6");

    private async Task<string> RegistrarPendiente(string correo, string nombre = "Ana")
    {
        var resp = await Registrar(new { nombre, email = correo, password = Password });
        Assert.Equal(HttpStatusCode.Accepted, resp.StatusCode);
        return api.Correo.Codigos[correo];
    }

    private async Task<Domain.Entities.Usuario> EnBase(string correo)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        return await db.Usuarios.AsNoTracking().SingleAsync(u => u.Email == correo);
    }

    private static async Task<string> Detalle(HttpResponseMessage resp) =>
        (await resp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString()!;

    // ── Registro ──────────────────────────────────────────────────────────

    [Fact]
    public async Task Registro_CreaCuentaSinVerificar_MandaCodigo_YNoDaSesion()
    {
        var correo = CorreoNuevo();
        var resp = await Registrar(new { nombre = "  Ana López ", email = "  " + correo.ToUpperInvariant(), password = Password });

        Assert.Equal(HttpStatusCode.Accepted, resp.StatusCode);
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(json.TryGetProperty("token", out _));
        var pendiente = json.Deserialize<RegistroPendienteDto>(JsonSerializerOptions.Web)!;
        Assert.Equal(correo, pendiente.Email); // normalizado en minúsculas
        Assert.Equal(60, pendiente.ReenviarEnSegundos);

        var codigo = api.Correo.Codigos[correo];
        Assert.Matches("^[0-9]{6}$", codigo);

        var u = await EnBase(correo);
        Assert.Equal("Ana López", u.Nombre);
        Assert.Equal("visitante", u.Rol);
        Assert.True(u.Activo);
        Assert.True(u.RecibirAlertas);
        Assert.False(u.EmailVerificado);
        Assert.Equal(0, u.IntentosVerificacion);
        Assert.NotNull(u.CodigoVerificacionHash);
        Assert.DoesNotContain(codigo, u.CodigoVerificacionHash); // se guarda solo el hash
        Assert.True(ContrasenaHasher.Verificar(codigo, u.CodigoVerificacionHash!));
        var vence = u.CodigoVerificacionExpira!.Value - api.Tiempo.GetUtcNow().UtcDateTime;
        Assert.InRange(vence.TotalMinutes, 14.9, 15.1);
    }

    [Fact]
    public async Task Registro_CorreoYaVerificado_409()
    {
        var correo = CorreoNuevo();
        var codigo = await RegistrarPendiente(correo);
        Assert.Equal(HttpStatusCode.OK, (await Verificar(correo, codigo)).StatusCode);

        var repetido = await Registrar(new { nombre = "Dos", email = correo.ToUpperInvariant(), password = "otra12345" });

        Assert.Equal(HttpStatusCode.Conflict, repetido.StatusCode);
        Assert.Contains("ya está registrado", await Detalle(repetido));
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
        var resp = await Registrar(new { nombre, email, password = Password });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Registro_NombreDeMasDe80_400()
    {
        var resp = await Registrar(new { nombre = new string('n', 81), email = CorreoNuevo(), password = Password });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task Registro_RolSiempreVisitante_AunqueMandeAdmin()
    {
        var correo = CorreoNuevo();
        var resp = await Registrar(new { nombre = "Intruso", email = correo, password = Password, rol = "admin", emailVerificado = true, activo = false });
        Assert.Equal(HttpStatusCode.Accepted, resp.StatusCode);

        var u = await EnBase(correo);
        Assert.Equal("visitante", u.Rol);
        Assert.True(u.Activo);
        Assert.False(u.EmailVerificado);

        var sesion = (await (await Verificar(correo, api.Correo.Codigos[correo])).Content.ReadFromJsonAsync<LoginRespuestaDto>())!;
        Assert.Equal("visitante", sesion.Usuario.Rol);
        Assert.Equal("visitante", new JwtSecurityTokenHandler().ReadJwtToken(sesion.Token).Claims.First(c => c.Type == "role").Value);

        using var lista = new HttpRequestMessage(HttpMethod.Get, "/api/Usuarios");
        lista.Headers.Authorization = new("Bearer", sesion.Token);
        Assert.Equal(HttpStatusCode.Forbidden, (await _cliente.SendAsync(lista)).StatusCode);
    }

    [Fact]
    public async Task Registro_SinVerificar_SePuedeRepetir_ConDatosNuevos()
    {
        var correo = CorreoNuevo();
        await RegistrarPendiente(correo, "Primero");

        // Antes del minuto: hay que esperar
        var pronto = await Registrar(new { nombre = "Segundo", email = correo, password = "nueva12345" });
        Assert.Equal(HttpStatusCode.TooManyRequests, pronto.StatusCode);

        api.Tiempo.Adelantar(TimeSpan.FromSeconds(61));
        var otra = await Registrar(new { nombre = "Segundo", email = correo, password = "nueva12345" });
        Assert.Equal(HttpStatusCode.Accepted, otra.StatusCode);

        Assert.Equal(HttpStatusCode.OK, (await Verificar(correo, api.Correo.Codigos[correo])).StatusCode);
        Assert.Equal("Segundo", (await EnBase(correo)).Nombre);
        Assert.Equal(HttpStatusCode.OK, (await Login(correo, "nueva12345")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(correo, Password)).StatusCode);
    }

    [Fact]
    public async Task Registro_SiFallaElCorreo_503_YNoQuedaLaCuenta()
    {
        var correo = CorreoNuevo();
        api.Correo.Fallar = true;
        try
        {
            var resp = await Registrar(new { nombre = "Ana", email = correo, password = Password });
            Assert.Equal(HttpStatusCode.ServiceUnavailable, resp.StatusCode);
        }
        finally
        {
            api.Correo.Fallar = false;
        }

        using (var scope = api.Services.CreateScope())
            Assert.False(await scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>().Usuarios.AnyAsync(u => u.Email == correo));

        // Puede intentarlo de nuevo de inmediato
        await RegistrarPendiente(correo);
    }

    // ── Login sin verificar ───────────────────────────────────────────────

    [Fact]
    public async Task Login_SinVerificar_403_ConMensaje()
    {
        var correo = CorreoNuevo();
        await RegistrarPendiente(correo);

        var resp = await Login(correo);

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Verifica tu correo", json.GetProperty("title").GetString());
        Assert.Equal("correo_no_verificado", json.GetProperty("codigo").GetString());
        Assert.Equal(correo, json.GetProperty("email").GetString());
    }

    [Fact]
    public async Task Login_SinVerificar_ConPasswordIncorrecta_401()
    {
        var correo = CorreoNuevo();
        await RegistrarPendiente(correo);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Login(correo, "incorrecta1")).StatusCode);
    }

    // ── Verificar ─────────────────────────────────────────────────────────

    [Fact]
    public async Task Verificar_CodigoCorrecto_DaSesion_YYaPuedeEntrar()
    {
        var correo = CorreoNuevo();
        var codigo = await RegistrarPendiente(correo);

        var resp = await Verificar(correo.ToUpperInvariant(), codigo);

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var sesion = (await resp.Content.ReadFromJsonAsync<LoginRespuestaDto>())!;
        Assert.False(string.IsNullOrWhiteSpace(sesion.Token));
        Assert.True(sesion.Usuario.EmailVerificado);
        Assert.Equal("visitante", sesion.Usuario.Rol);

        var u = await EnBase(correo);
        Assert.True(u.EmailVerificado);
        Assert.Null(u.CodigoVerificacionHash);
        Assert.Null(u.CodigoVerificacionExpira);

        using var yo = new HttpRequestMessage(HttpMethod.Get, "/api/Auth/yo");
        yo.Headers.Authorization = new("Bearer", sesion.Token);
        Assert.Equal(HttpStatusCode.OK, (await _cliente.SendAsync(yo)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Login(correo)).StatusCode);

        // El mismo código ya no sirve
        Assert.Equal(HttpStatusCode.Conflict, (await Verificar(correo, codigo)).StatusCode);
    }

    [Fact]
    public async Task Verificar_CodigoIncorrecto_400_YCuentaIntentos()
    {
        var correo = CorreoNuevo();
        var codigo = await RegistrarPendiente(correo);

        var resp = await Verificar(correo, OtroCodigo(codigo));

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Contains("quedan 4 intentos", await Detalle(resp));
        Assert.Equal(1, (await EnBase(correo)).IntentosVerificacion);
    }

    [Fact]
    public async Task Verificar_CincoIntentosFallidos_InvalidaElCodigo()
    {
        var correo = CorreoNuevo();
        var codigo = await RegistrarPendiente(correo);

        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.BadRequest, (await Verificar(correo, OtroCodigo(codigo))).StatusCode);

        var correcto = await Verificar(correo, codigo);
        Assert.Equal(HttpStatusCode.BadRequest, correcto.StatusCode);
        Assert.Contains("no quedan intentos", await Detalle(correcto));
        Assert.False((await EnBase(correo)).EmailVerificado);
    }

    [Fact]
    public async Task Verificar_CodigoVencido_400()
    {
        var correo = CorreoNuevo();
        var codigo = await RegistrarPendiente(correo);

        api.Tiempo.Adelantar(TimeSpan.FromMinutes(16));
        var resp = await Verificar(correo, codigo);

        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Contains("venció", await Detalle(resp));
    }

    [Theory]
    [InlineData("12345")]
    [InlineData("abcdef")]
    [InlineData("1234567")]
    public async Task Verificar_CodigoConFormatoInvalido_400(string codigo)
    {
        var correo = CorreoNuevo();
        await RegistrarPendiente(correo);
        Assert.Equal(HttpStatusCode.BadRequest, (await Verificar(correo, codigo)).StatusCode);
        Assert.Equal(0, (await EnBase(correo)).IntentosVerificacion);
    }

    // ── Reenviar ──────────────────────────────────────────────────────────

    [Fact]
    public async Task Reenviar_AntesDeUnMinuto_429_ConRetryAfter()
    {
        var correo = CorreoNuevo();
        await RegistrarPendiente(correo);

        var resp = await Reenviar(correo);

        Assert.Equal(HttpStatusCode.TooManyRequests, resp.StatusCode);
        Assert.NotNull(resp.Headers.RetryAfter);
        var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.InRange(json.GetProperty("reenviarEnSegundos").GetInt32(), 1, 60);
    }

    [Fact]
    public async Task Reenviar_DespuesDeUnMinuto_MandaCodigoNuevo_YElViejoNoSirve()
    {
        var correo = CorreoNuevo();
        var viejo = await RegistrarPendiente(correo);
        Assert.Equal(HttpStatusCode.BadRequest, (await Verificar(correo, OtroCodigo(viejo))).StatusCode);

        api.Tiempo.Adelantar(TimeSpan.FromSeconds(61));
        var resp = await Reenviar(correo);
        Assert.Equal(HttpStatusCode.Accepted, resp.StatusCode);
        var nuevo = api.Correo.Codigos[correo];
        Assert.Equal(0, (await EnBase(correo)).IntentosVerificacion); // los intentos vuelven a 5

        if (nuevo != viejo)
            Assert.Equal(HttpStatusCode.BadRequest, (await Verificar(correo, viejo)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Verificar(correo, nuevo)).StatusCode);
    }

    [Fact]
    public async Task Reenviar_CuentaYaVerificada_409_YCorreoInexistente_400()
    {
        var correo = CorreoNuevo();
        Assert.Equal(HttpStatusCode.OK, (await Verificar(correo, await RegistrarPendiente(correo))).StatusCode);

        Assert.Equal(HttpStatusCode.Conflict, (await Reenviar(correo)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await Reenviar(CorreoNuevo())).StatusCode);
    }

    // ── Limpieza ──────────────────────────────────────────────────────────

    [Fact]
    public async Task Limpieza_BorraSoloSinVerificarDeMasDe24h()
    {
        var viejaSinVerificar = CorreoNuevo();
        var viejaVerificada = CorreoNuevo();
        await RegistrarPendiente(viejaSinVerificar);
        Assert.Equal(HttpStatusCode.OK, (await Verificar(viejaVerificada, await RegistrarPendiente(viejaVerificada))).StatusCode);

        api.Tiempo.Adelantar(TimeSpan.FromHours(23));
        var reciente = CorreoNuevo();
        await RegistrarPendiente(reciente);
        api.Tiempo.Adelantar(TimeSpan.FromHours(2));

        using var scope = api.Services.CreateScope();
        var borradas = await scope.ServiceProvider.GetRequiredService<IRegistroService>().BorrarSinVerificarAsync();

        Assert.True(borradas >= 1);
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        Assert.False(await db.Usuarios.AnyAsync(u => u.Email == viejaSinVerificar));
        Assert.True(await db.Usuarios.AnyAsync(u => u.Email == viejaVerificada));
        Assert.True(await db.Usuarios.AnyAsync(u => u.Email == reciente));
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
