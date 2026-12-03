using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;

namespace InvernaderoInteligente.Tests;

/// <summary>Un usuario borrado, desactivado, con otro rol o con otra contraseña deja de tener sesión al momento.</summary>
public sealed class SesionSeguraTests : IDisposable
{
    private readonly ApiPruebas _api = new();

    public void Dispose() => _api.Dispose();

    private async Task<(HttpClient Cliente, int Id)> Usuario(string rol)
    {
        var c = _api.CreateClient();
        var id = await Sesiones.Iniciar(_api, c, rol);
        return (c, id);
    }

    private static Task<HttpStatusCode> Estado(HttpClient c) =>
        c.GetAsync("/api/Auth/yo").ContinueWith(t => t.Result.StatusCode);

    private async Task<string> CorreoDe(int id)
    {
        using var scope = _api.Services.CreateScope();
        return (await scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>().Usuarios.FindAsync(id))!.Email;
    }

    [Fact]
    public async Task ElTokenLlevaElSello_YNoSeMandaAlCliente()
    {
        var (c, id) = await Usuario("visitante");
        var token = c.DefaultRequestHeaders.Authorization!.Parameter!;

        var sello = new JwtSecurityTokenHandler().ReadJwtToken(token).Claims.Single(x => x.Type == "sello").Value;
        Assert.False(string.IsNullOrWhiteSpace(sello));
        var yo = await c.GetStringAsync("/api/Auth/yo");
        Assert.DoesNotContain(sello, yo);
        Assert.DoesNotContain("sello", yo, StringComparison.OrdinalIgnoreCase);
    }

    [Theory]
    [InlineData("desactivar")]
    [InlineData("borrar")]
    [InlineData("rol")]
    [InlineData("contrasena")]
    public async Task CambiosDelAdmin_CierranLaSesionAlMomento(string cambio)
    {
        var (usuario, id) = await Usuario("operador");
        var (admin, _) = await Usuario("admin");
        Assert.Equal(HttpStatusCode.OK, await Estado(usuario));

        var resp = cambio switch
        {
            "desactivar" => await admin.PutAsJsonAsync($"/api/Usuarios/{id}", new { activo = false }),
            "borrar" => await admin.DeleteAsync($"/api/Usuarios/{id}"),
            "rol" => await admin.PutAsJsonAsync($"/api/Usuarios/{id}", new { rol = "visitante" }),
            _ => await admin.PutAsJsonAsync($"/api/Usuarios/{id}", new { password = "otra-clave-123" })
        };
        Assert.True(resp.IsSuccessStatusCode);

        Assert.Equal(HttpStatusCode.Unauthorized, await Estado(usuario));
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await usuario.PostAsJsonAsync("/api/Comandos", new { accion = "estado" })).StatusCode);
    }

    [Fact]
    public async Task RolCambiado_AlVolverAEntrarTieneElNuevo()
    {
        var (usuario, id) = await Usuario("visitante");
        var (admin, _) = await Usuario("admin");
        await admin.PutAsJsonAsync($"/api/Usuarios/{id}", new { rol = "operador" });
        Assert.Equal(HttpStatusCode.Unauthorized, await Estado(usuario));

        var login = await _api.CreateClient().PostAsJsonAsync("/api/Auth/login", new { email = await CorreoDe(id), password = Sesiones.Password });
        var sesion = (await login.Content.ReadFromJsonAsync<LoginRespuestaDto>())!;
        Assert.Equal("operador", sesion.Usuario.Rol);
    }

    [Fact]
    public async Task CambioDirectoEnLaBase_SeNotaAlVencerElCache()
    {
        var api = _api.WithWebHostBuilder(b => b.UseSetting("Auth:SegundosCacheSesion", "1"));
        var c = api.CreateClient();
        var id = await Sesiones.Iniciar(_api, c, "operador");
        Assert.Equal(HttpStatusCode.OK, await Estado(c));

        using (var scope = _api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
            await db.Usuarios.Where(u => u.Id == id).ExecuteUpdateAsync(s => s.SetProperty(u => u.Activo, false));
        }
        await Task.Delay(TimeSpan.FromMilliseconds(1300));

        Assert.Equal(HttpStatusCode.Unauthorized, await Estado(c));
    }

    [Fact]
    public async Task TokenSinSello_401()
    {
        var (c, id) = await Usuario("admin");
        var auth = _api.Services.GetRequiredService<AuthOpciones>();
        var sinSello = new JwtSecurityTokenHandler().WriteToken(new JwtSecurityToken(
            AuthOpciones.Emisor, AuthOpciones.Audiencia,
            [new Claim("sub", id.ToString()), new Claim("role", "admin"), new Claim("name", "Ana")],
            DateTime.UtcNow.AddMinutes(-1), DateTime.UtcNow.AddHours(1),
            new SigningCredentials(new SymmetricSecurityKey(auth.Llave), SecurityAlgorithms.HmacSha256)));
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", sinSello);

        Assert.Equal(HttpStatusCode.Unauthorized, await Estado(c));
    }

    // ── Cambiar mi contraseña ─────────────────────────────────────────────

    [Fact]
    public async Task CambiarContrasena_PideLaActual_YCierraLasOtrasSesiones()
    {
        var (telefono1, id) = await Usuario("visitante");
        var telefono2 = _api.CreateClient();
        var correo = await CorreoDe(id);
        var login2 = await telefono2.PostAsJsonAsync("/api/Auth/login", new { email = correo, password = Sesiones.Password });
        telefono2.DefaultRequestHeaders.Authorization = new("Bearer", (await login2.Content.ReadFromJsonAsync<LoginRespuestaDto>())!.Token);

        // Actual incorrecta: 400 (no 401, la app no debe cerrar la sesión) y nada cambia
        var mala = await telefono1.PutAsJsonAsync("/api/Usuarios/yo/contrasena", new { actual = "no-es-esta", nueva = "nueva-clave-123" });
        Assert.Equal(HttpStatusCode.BadRequest, mala.StatusCode);
        Assert.Equal(HttpStatusCode.OK, await Estado(telefono1));

        var resp = await telefono1.PutAsJsonAsync("/api/Usuarios/yo/contrasena", new { actual = Sesiones.Password, nueva = "nueva-clave-123" });
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        var nuevaSesion = (await resp.Content.ReadFromJsonAsync<LoginRespuestaDto>())!;

        // El otro teléfono y el token viejo ya no sirven; el token nuevo sí
        Assert.Equal(HttpStatusCode.Unauthorized, await Estado(telefono2));
        Assert.Equal(HttpStatusCode.Unauthorized, await Estado(telefono1));
        telefono1.DefaultRequestHeaders.Authorization = new("Bearer", nuevaSesion.Token);
        Assert.Equal(HttpStatusCode.OK, await Estado(telefono1));

        var anon = _api.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await anon.PostAsJsonAsync("/api/Auth/login", new { email = correo, password = Sesiones.Password })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await anon.PostAsJsonAsync("/api/Auth/login", new { email = correo, password = "nueva-clave-123" })).StatusCode);
    }

    [Theory]
    [InlineData("corta")]
    [InlineData(Sesiones.Password)] // igual a la actual
    public async Task CambiarContrasena_NuevaInvalida_400(string nueva)
    {
        var (c, _) = await Usuario("visitante");
        var resp = await c.PutAsJsonAsync("/api/Usuarios/yo/contrasena", new { actual = Sesiones.Password, nueva });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public async Task CambiarContrasena_SinSesion_401()
    {
        var resp = await _api.CreateClient().PutAsJsonAsync("/api/Usuarios/yo/contrasena", new { actual = "x", nueva = "nueva-clave-123" });
        Assert.Equal(HttpStatusCode.Unauthorized, resp.StatusCode);
    }
}

/// <summary>"Olvidé mi contraseña": mismas reglas que la verificación del correo.</summary>
public sealed class RecuperarContrasenaTests : IDisposable
{
    private readonly ApiPruebas _api = new();
    private readonly HttpClient _anon;

    public RecuperarContrasenaTests() => _anon = _api.CreateClient();

    public void Dispose() => _api.Dispose();

    private async Task<(HttpClient Sesion, string Correo)> Cuenta()
    {
        var c = _api.CreateClient();
        var id = await Sesiones.Iniciar(_api, c, "operador");
        using var scope = _api.Services.CreateScope();
        var correo = (await scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>().Usuarios.FindAsync(id))!.Email;
        return (c, correo);
    }

    private Task<HttpResponseMessage> Olvide(string email) =>
        _anon.PostAsJsonAsync("/api/Auth/olvide-contrasena", new { email });

    private Task<HttpResponseMessage> Restablecer(string email, string codigo, string nueva = "recuperada-123") =>
        _anon.PostAsJsonAsync("/api/Auth/restablecer-contrasena", new { email, codigo, nueva });

    private static async Task<string> Detalle(HttpResponseMessage r) =>
        (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString()!;

    private static string Otro(string codigo) => ((int.Parse(codigo) + 1) % 1_000_000).ToString("D6");

    [Fact]
    public async Task CorreoQueNoExiste_MismaRespuesta_YNoMandaNada()
    {
        var antes = _api.Correo.EnviadosRecuperacion;
        var (_, correo) = await Cuenta();

        var existe = await Olvide(correo);
        var noExiste = await Olvide($"nadie-{Guid.NewGuid():N}@x.com");

        Assert.Equal(HttpStatusCode.Accepted, existe.StatusCode);
        Assert.Equal(HttpStatusCode.Accepted, noExiste.StatusCode);
        Assert.Equal(await existe.Content.ReadAsStringAsync(), await noExiste.Content.ReadAsStringAsync());
        Assert.Equal(antes + 1, _api.Correo.EnviadosRecuperacion);
    }

    [Fact]
    public async Task CodigoCorrecto_CambiaLaContrasena_CierraLasSesiones_YDaUnaNueva()
    {
        var (sesionVieja, correo) = await Cuenta();
        await Olvide(correo);
        var codigo = _api.Correo.CodigosRecuperacion[correo];
        Assert.Matches("^[0-9]{6}$", codigo);

        var resp = await Restablecer(correo.ToUpperInvariant(), codigo);

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.False(string.IsNullOrWhiteSpace((await resp.Content.ReadFromJsonAsync<LoginRespuestaDto>())!.Token));
        Assert.Equal(HttpStatusCode.Unauthorized, (await sesionVieja.GetAsync("/api/Auth/yo")).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await _anon.PostAsJsonAsync("/api/Auth/login", new { email = correo, password = "recuperada-123" })).StatusCode);

        // El código sirve una sola vez
        Assert.Equal(HttpStatusCode.BadRequest, (await Restablecer(correo, codigo, "otra-clave-456")).StatusCode);
    }

    [Fact]
    public async Task CincoIntentosFallidos_ElCodigoDejaDeServir()
    {
        var (_, correo) = await Cuenta();
        await Olvide(correo);
        var codigo = _api.Correo.CodigosRecuperacion[correo];

        for (var i = 1; i <= 4; i++)
            Assert.Contains($"{5 - i}", await Detalle(await Restablecer(correo, Otro(codigo))));
        Assert.Contains("Ya no quedan intentos", await Detalle(await Restablecer(correo, Otro(codigo))));

        var correcto = await Restablecer(correo, codigo);
        Assert.Equal(HttpStatusCode.BadRequest, correcto.StatusCode);
        Assert.Contains("Ya no quedan intentos", await Detalle(correcto));
    }

    [Fact]
    public async Task CodigoVencido_A_Los15Minutos()
    {
        var (_, correo) = await Cuenta();
        await Olvide(correo);
        var codigo = _api.Correo.CodigosRecuperacion[correo];
        _api.Tiempo.Adelantar(TimeSpan.FromMinutes(15) + TimeSpan.FromSeconds(1));

        var resp = await Restablecer(correo, codigo);
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
        Assert.Contains("venció", await Detalle(resp));
    }

    [Fact]
    public async Task UnCodigoPorMinuto()
    {
        var (_, correo) = await Cuenta();
        await Olvide(correo);
        var primero = _api.Correo.CodigosRecuperacion[correo];
        var enviados = _api.Correo.EnviadosRecuperacion;

        Assert.Equal(HttpStatusCode.Accepted, (await Olvide(correo)).StatusCode); // misma respuesta...
        Assert.Equal(enviados, _api.Correo.EnviadosRecuperacion);                 // ...pero no manda otro
        Assert.Equal(primero, _api.Correo.CodigosRecuperacion[correo]);

        _api.Tiempo.Adelantar(TimeSpan.FromSeconds(61));
        await Olvide(correo);
        Assert.Equal(enviados + 1, _api.Correo.EnviadosRecuperacion);
        // El código anterior ya no sirve (salvo la casualidad de que salga el mismo número)
        if (primero != _api.Correo.CodigosRecuperacion[correo])
            Assert.Equal(HttpStatusCode.BadRequest, (await Restablecer(correo, primero)).StatusCode);
    }

    [Fact]
    public async Task CuentaSinVerificar_NoRecibeCodigo()
    {
        var correo = $"pend-{Guid.NewGuid():N}@x.com";
        await _anon.PostAsJsonAsync("/api/Auth/registro", new { nombre = "Ana", email = correo, password = Sesiones.Password });
        var antes = _api.Correo.EnviadosRecuperacion;

        Assert.Equal(HttpStatusCode.Accepted, (await Olvide(correo)).StatusCode);
        Assert.Equal(antes, _api.Correo.EnviadosRecuperacion);
    }

    [Fact]
    public async Task CorreoCaido_MismaRespuestaQueSiNoExistiera_YSePuedeReintentarSinEsperar()
    {
        var (_, correo) = await Cuenta();
        var noExiste = await Olvide($"nadie-{Guid.NewGuid():N}@x.com");
        _api.Correo.Fallar = true;
        try
        {
            var caido = await Olvide(correo);
            Assert.Equal(HttpStatusCode.Accepted, caido.StatusCode);
            Assert.Equal(await noExiste.Content.ReadAsStringAsync(), await caido.Content.ReadAsStringAsync());
        }
        finally
        {
            _api.Correo.Fallar = false;
        }
        Assert.False(_api.Correo.CodigosRecuperacion.ContainsKey(correo));
        var antes = _api.Correo.EnviadosRecuperacion;
        await Olvide(correo);
        Assert.Equal(antes + 1, _api.Correo.EnviadosRecuperacion);
    }
}

/// <summary>Push: cada teléfono tiene dueño y solo reciben los usuarios activos y verificados.</summary>
public sealed class PushPorUsuarioTests : IDisposable
{
    private readonly ApiPruebas _api = new();

    public void Dispose() => _api.Dispose();

    private static string Token() => $"ExponentPushToken[{Guid.NewGuid():N}]";

    private async Task<List<string>> Destinatarios()
    {
        using var scope = _api.Services.CreateScope();
        return await EnvioAlertasWorker.TokensPushAsync(scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>(), default);
    }

    [Fact]
    public async Task SoloUsuariosActivosYVerificados_YSinTelefonosSinDueno()
    {
        var ana = _api.CreateClient();
        var idAna = await Sesiones.Iniciar(_api, ana, "visitante");
        var beto = _api.CreateClient();
        var idBeto = await Sesiones.Iniciar(_api, beto, "visitante");
        var (tAna, tBeto, tViejo) = (Token(), Token(), Token());

        Assert.Equal(HttpStatusCode.NoContent, (await ana.PostAsJsonAsync("/api/Dispositivos/push-token", new { token = tAna, activo = true })).StatusCode);
        await beto.PostAsJsonAsync("/api/Dispositivos/push-token", new { token = tBeto, activo = true });
        using (var scope = _api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
            db.DispositivosPush.Add(new DispositivoPush { Token = tViejo, Activo = true }); // registrado antes, sin dueño
            await db.SaveChangesAsync();
            Assert.Equal(idAna, (await db.DispositivosPush.SingleAsync(d => d.Token == tAna)).UsuarioId);
            await db.Usuarios.Where(u => u.Id == idBeto).ExecuteUpdateAsync(s => s.SetProperty(u => u.Activo, false));
        }

        var destinatarios = await Destinatarios();
        Assert.Contains(tAna, destinatarios);
        Assert.DoesNotContain(tBeto, destinatarios);
        Assert.DoesNotContain(tViejo, destinatarios);
    }

    [Fact]
    public async Task Baja_SinSesion_ApagaElTelefono()
    {
        var ana = _api.CreateClient();
        await Sesiones.Iniciar(_api, ana, "visitante");
        var token = Token();
        await ana.PostAsJsonAsync("/api/Dispositivos/push-token", new { token, activo = true });
        Assert.Contains(token, await Destinatarios());

        var resp = await _api.CreateClient().PostAsJsonAsync("/api/Dispositivos/push-token/baja", new { token });

        Assert.Equal(HttpStatusCode.NoContent, resp.StatusCode);
        Assert.DoesNotContain(token, await Destinatarios());
    }

    [Fact]
    public async Task Baja_TokenConFormatoInvalido_400()
    {
        var resp = await _api.CreateClient().PostAsJsonAsync("/api/Dispositivos/push-token/baja", new { token = "cualquier-cosa" });
        Assert.Equal(HttpStatusCode.BadRequest, resp.StatusCode);
    }

    [Fact]
    public void Esquema_SesionSegura_Idempotente()
    {
        var sql = EsquemaSqlServer.SesionSegura;
        Assert.Contains("IF COL_LENGTH(N'Usuarios', N'SelloSeguridad') IS NULL", sql);
        Assert.Contains("IF COL_LENGTH(N'Usuarios', N'CodigoRecuperacionHash') IS NULL", sql);
        Assert.Contains("IF COL_LENGTH(N'DispositivosPush', N'UsuarioId') IS NULL", sql);
    }
}
