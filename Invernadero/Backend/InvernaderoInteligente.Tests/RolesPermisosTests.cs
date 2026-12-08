using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>Crea un usuario verificado con el rol pedido y deja su token en el cliente.</summary>
public static class Sesiones
{
    public const string Password = "secreta123";

    public static async Task<int> Iniciar(ApiPruebas api, HttpClient cliente, string rol)
    {
        var correo = $"{rol}-{Guid.NewGuid():N}@x.com";
        Assert.Equal(HttpStatusCode.Accepted,
            (await cliente.PostAsJsonAsync("/api/Auth/registro", new { nombre = "Ana", email = correo, password = Password })).StatusCode);
        Assert.Equal(HttpStatusCode.OK,
            (await cliente.PostAsJsonAsync("/api/Auth/verificar", new { email = correo, codigo = api.Correo.Codigos[correo] })).StatusCode);

        // El registro siempre crea "visitante": el rol se sube directo en la base (como lo haría un admin)
        int id;
        using (var scope = api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
            var u = await db.Usuarios.SingleAsync(x => x.Email == correo);
            u.Rol = rol;
            await db.SaveChangesAsync();
            id = u.Id;
        }

        var login = await cliente.PostAsJsonAsync("/api/Auth/login", new { email = correo, password = Password });
        var sesion = (await login.Content.ReadFromJsonAsync<LoginRespuestaDto>())!;
        Assert.Equal(rol, sesion.Usuario.Rol);
        cliente.DefaultRequestHeaders.Authorization = new("Bearer", sesion.Token);
        return id;
    }
}

/// <summary>Matriz de permisos: visitante solo ve, operador controla, admin gestiona usuarios.</summary>
public sealed class RolesPermisosTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private static readonly object[] DeOperador =
    [
        new { accion = "regar" },
        new { accion = "detener_riego" },
        new { accion = "ventilador", encender = true },
        new { accion = "lampara", encender = false }
    ];

    // El paro queda activo en la base compartida de esta clase y bloquearía las demás pruebas:
    // aquí solo se prueba que el visitante no puede; el operador y el admin, en ParoEmergenciaTests.
    private static readonly object Paro = new { accion = "paro_emergencia" };

    private static readonly object[] DeAdmin =
    [
        new { accion = "modo_auto", activo = false },
        new { accion = "modo_auto", activo = true },
        new { accion = "umbral", humedadMinima = 40 }
    ];

    /// <summary>Comandos del día a día: operador y admin (sin el paro, ver arriba).</summary>
    public static TheoryData<object> ComandosDeOperador => new(DeOperador);

    /// <summary>Ajustes: solo admin (modo_auto incluye reanudar después de un paro).</summary>
    public static TheoryData<object> ComandosDeAdmin => new(DeAdmin);

    /// <summary>Todos los comandos que cambian algo en la Raspberry.</summary>
    public static TheoryData<object> ComandosDeControl => new([.. DeOperador, Paro, .. DeAdmin]);

    /// <summary>Lo que el admin puede mandar en la base compartida (sin el paro).</summary>
    public static TheoryData<object> ComandosDeAdminYOperador => new([.. DeOperador, .. DeAdmin]);

    private (HttpClient Cliente, IoTHubFalso Hub) ClienteConHub()
    {
        var hub = new IoTHubFalso();
        var cliente = api.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddSingleton<IComandosDispositivo>(hub))).CreateClient();
        return (cliente, hub);
    }

    private static async Task<string> Detalle(HttpResponseMessage resp) =>
        (await resp.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>()).GetProperty("detail").GetString()!;

    private static MultipartFormDataContent Voz(string texto) =>
        new() { { new StringContent(texto), "transcription" } };

    // ── Comandos ──────────────────────────────────────────────────────────

    [Theory]
    [MemberData(nameof(ComandosDeControl))]
    public async Task Visitante_CadaComandoDeControl_403_YNoLlegaALaRaspberry(object comando)
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "visitante");

        var resp = await cliente.PostAsJsonAsync("/api/Comandos", comando);

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        Assert.Equal(0, hub.Llamadas);
    }

    [Fact]
    public async Task Visitante_PuedePedirEstado()
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "visitante");

        var resp = await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "estado" });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Contains("estado", hub.Acciones);
    }

    [Theory]
    [MemberData(nameof(ComandosDeAdmin))]
    public async Task Operador_ComandosDeAdmin_403_YNoLleganALaRaspberry(object comando)
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "operador");

        var resp = await cliente.PostAsJsonAsync("/api/Comandos", comando);

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        Assert.Contains("solo un administrador", await Detalle(resp));
        Assert.Equal(0, hub.Llamadas);
    }

    [Theory]
    [MemberData(nameof(ComandosDeAdminYOperador))]
    public async Task Admin_TodosLosComandos_200(object comando)
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "admin");

        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsJsonAsync("/api/Comandos", comando)).StatusCode);
        Assert.Equal(1, hub.Llamadas);
    }

    [Theory]
    [MemberData(nameof(ComandosDeOperador))]
    public async Task Operador_ComandosDeOperador_200(object comando)
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "operador");

        var resp = await cliente.PostAsJsonAsync("/api/Comandos", comando);

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal(1, hub.Llamadas);
    }

    [Fact]
    public async Task Admin_PuedeMandarComandos()
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "admin");

        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "regar" })).StatusCode);
        Assert.Contains("regar", hub.Acciones);
    }

    [Fact]
    public async Task SinSesion_Comandos_401()
    {
        var (cliente, hub) = ClienteConHub();
        Assert.Equal(HttpStatusCode.Unauthorized,
            (await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "estado" })).StatusCode);
        Assert.Equal(0, hub.Llamadas);
    }

    // ── Voz ───────────────────────────────────────────────────────────────

    [Theory]
    [InlineData("riega la planta")]
    [InlineData("estado")]
    public async Task Visitante_Voz_403(string texto)
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "visitante");

        var resp = await cliente.PostAsync("/api/speech/receive", Voz(texto));

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        Assert.Equal(0, hub.Llamadas);
    }

    [Fact]
    public async Task Operador_Voz_EjecutaLaOrden()
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "operador");

        var resp = await cliente.PostAsync("/api/speech/receive", Voz("riega la planta"));

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Contains("regar", hub.Acciones);
    }

    [Theory]
    [InlineData("activa el modo automático", "modo_auto")]
    [InlineData("pausa el riego automático", "modo_auto")]
    public async Task Operador_VozDeAdmin_403_SinPermiso_YNoLlegaALaRaspberry(string texto, string accion)
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "operador");

        var resp = await cliente.PostAsync("/api/speech/receive", Voz(texto));

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        var json = await resp.Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.Equal("sin_permiso", json.GetProperty("codigo").GetString());
        Assert.Equal(accion, json.GetProperty("accion").GetString());
        Assert.Equal(texto, json.GetProperty("texto").GetString());
        Assert.Contains("solo un administrador", json.GetProperty("detail").GetString());
        Assert.Equal(0, hub.Llamadas);
    }

    [Fact]
    public async Task Admin_VozModoAutomatico_LlegaALaRaspberry()
    {
        var (cliente, hub) = ClienteConHub();
        await Sesiones.Iniciar(api, cliente, "admin");

        var resp = await cliente.PostAsync("/api/speech/receive", Voz("activa el modo automático"));

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Contains("modo_auto", hub.Acciones);
    }

    [Fact]
    public async Task EstadoDeVoz_SigueSiendoPublico()
    {
        var resp = await api.CreateClient().GetAsync("/api/speech/estado");
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
    }

    // ── Lo que el visitante sí puede ver ─────────────────────────────────

    [Theory]
    [InlineData("/api/Alertas")]
    [InlineData("/api/Diagnosticos")]
    [InlineData("/api/Mediciones")]
    public async Task Visitante_PuedeVer(string ruta)
    {
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "visitante");

        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync(ruta)).StatusCode);
    }

    [Fact]
    public async Task Visitante_NoRegistraMediciones_Operador_Si()
    {
        var medicion = new { fecha = DateTime.UtcNow.Date, alturaCm = 12.5, hojas = 8 };

        var visitante = api.CreateClient();
        await Sesiones.Iniciar(api, visitante, "visitante");
        Assert.Equal(HttpStatusCode.Forbidden, (await visitante.PostAsJsonAsync("/api/Mediciones", medicion)).StatusCode);

        var operador = api.CreateClient();
        await Sesiones.Iniciar(api, operador, "operador");
        Assert.Equal(HttpStatusCode.OK, (await operador.PostAsJsonAsync("/api/Mediciones", medicion)).StatusCode);
    }

    // ── Gestión de usuarios y salud: solo admin ──────────────────────────

    [Theory]
    [InlineData("visitante", HttpStatusCode.Forbidden)]
    [InlineData("operador", HttpStatusCode.Forbidden)]
    [InlineData("admin", HttpStatusCode.OK)]
    public async Task GestionDeUsuarios_SoloAdmin(string rol, HttpStatusCode esperado)
    {
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, rol);

        Assert.Equal(esperado, (await cliente.GetAsync("/api/Usuarios")).StatusCode);
    }

    [Theory]
    [InlineData("visitante")]
    [InlineData("operador")]
    public async Task SaludDetallada_NoAdmin_403(string rol)
    {
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, rol);

        Assert.Equal(HttpStatusCode.Forbidden, (await cliente.GetAsync("/api/Salud")).StatusCode);
    }

    [Fact]
    public async Task SaludDetallada_Admin_NoEsProhibida()
    {
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "admin");

        var status = (await cliente.GetAsync("/api/Salud")).StatusCode;
        Assert.NotEqual(HttpStatusCode.Forbidden, status);
        Assert.NotEqual(HttpStatusCode.Unauthorized, status);
    }

    // ── Nadie se sube de rol a sí mismo ──────────────────────────────────

    [Theory]
    [InlineData("visitante", "operador")]
    [InlineData("visitante", "admin")]
    [InlineData("operador", "admin")]
    public async Task NoAdmin_NoPuedeSubirseDeRol(string rol, string nuevoRol)
    {
        var cliente = api.CreateClient();
        var id = await Sesiones.Iniciar(api, cliente, rol);

        var resp = await cliente.PutAsJsonAsync($"/api/Usuarios/{id}", new { rol = nuevoRol });

        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);
        Assert.Equal(rol, await RolEnBase(id));
    }

    [Fact]
    public async Task Admin_NoPuedeCambiarSuPropioRol()
    {
        var cliente = api.CreateClient();
        var id = await Sesiones.Iniciar(api, cliente, "admin");

        var resp = await cliente.PutAsJsonAsync($"/api/Usuarios/{id}", new { rol = "visitante" });

        Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
        Assert.Equal("admin", await RolEnBase(id));
    }

    [Fact]
    public async Task Admin_SubeAVisitanteAOperador_YYaPuedeControlar()
    {
        var (visitante, hub) = ClienteConHub();
        var idVisitante = await Sesiones.Iniciar(api, visitante, "visitante");
        var admin = api.CreateClient();
        await Sesiones.Iniciar(api, admin, "admin");

        var resp = await admin.PutAsJsonAsync($"/api/Usuarios/{idVisitante}", new { rol = "operador" });

        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.Equal("operador", (await resp.Content.ReadFromJsonAsync<UsuarioDto>())!.Rol);
        Assert.Equal("operador", await RolEnBase(idVisitante));
    }

    [Theory]
    [InlineData("visitante", HttpStatusCode.Created)]
    [InlineData("operador", HttpStatusCode.Created)]
    [InlineData("admin", HttpStatusCode.Created)]
    [InlineData("superusuario", HttpStatusCode.BadRequest)]
    public async Task Admin_CreaUsuariosConLosTresRoles(string rol, HttpStatusCode esperado)
    {
        var admin = api.CreateClient();
        await Sesiones.Iniciar(api, admin, "admin");

        var resp = await admin.PostAsJsonAsync("/api/Usuarios",
            new { nombre = "Nuevo", email = $"n-{Guid.NewGuid():N}@x.com", password = "secreta123", rol });

        Assert.Equal(esperado, resp.StatusCode);
    }

    private async Task<string> RolEnBase(int id)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        return (await db.Usuarios.AsNoTracking().SingleAsync(u => u.Id == id)).Rol;
    }
}

/// <summary>El handler de la política EnviarComando, sin HTTP.</summary>
public class ComandoAutorizacionHandlerTests
{
    private static async Task<bool> Autoriza(string? rol, string accion)
    {
        var identidad = rol is null
            ? new ClaimsIdentity()
            : new ClaimsIdentity([new Claim("role", rol)], "pruebas", "name", "role");
        var contexto = new AuthorizationHandlerContext(
            [new RequisitoComando()], new ClaimsPrincipal(identidad), new ComandoDto { Accion = accion });
        await new ComandoAutorizacionHandler().HandleAsync(contexto);
        return contexto.HasSucceeded;
    }

    [Theory]
    [InlineData("visitante", "estado", true)]
    [InlineData("visitante", "regar", false)]
    [InlineData("visitante", "umbral", false)]
    [InlineData("visitante", "paro_emergencia", false)]
    [InlineData("operador", "regar", true)]
    [InlineData("operador", "detener_riego", true)]
    [InlineData("operador", "ventilador", true)]
    [InlineData("operador", "lampara", true)]
    [InlineData("operador", "paro_emergencia", true)]
    [InlineData("operador", "estado", true)]
    [InlineData("operador", "umbral", false)]
    [InlineData("operador", "modo_auto", false)]
    [InlineData("operador", "ajuste_nuevo", false)]
    [InlineData("admin", "paro_emergencia", true)]
    [InlineData("admin", "umbral", true)]
    [InlineData("admin", "modo_auto", true)]
    [InlineData("admin", "ajuste_nuevo", true)]
    [InlineData("desconocido", "estado", false)]
    [InlineData(null, "estado", false)]
    public async Task Matriz(string? rol, string accion, bool permitido) =>
        Assert.Equal(permitido, await Autoriza(rol, accion));
}

/// <summary>El script de Azure SQL acepta el rol nuevo y se puede correr en cada arranque.</summary>
public class EsquemaRolesTests
{
    [Fact]
    public void CheckDeRol_IncluyeVisitante_YEsIdempotente()
    {
        var sql = EsquemaSqlServer.Usuarios;

        Assert.Contains("N'admin', N'operador', N'visitante'", sql);
        Assert.Contains("N''admin'', N''operador'', N''visitante''", sql);
        // Solo se borra el CHECK viejo (el que no conoce "visitante") y solo se crea si no existe
        Assert.Contains("[definition] NOT LIKE N'%visitante%'", sql);
        Assert.Contains("IF NOT EXISTS (SELECT 1 FROM sys.check_constraints", sql);
    }
}
