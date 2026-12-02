using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>Desactivar a alguien o cambiarle el rol surte efecto de inmediato (no a las 12 h).</summary>
public sealed class RevocacionSesionTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private static async Task<UsuarioDto> Yo(HttpClient cliente) =>
        (await cliente.GetFromJsonAsync<UsuarioDto>("/api/Auth/yo"))!;

    [Fact]
    public async Task CuentaDesactivada_SuTokenDejaDeServir()
    {
        var conAdmin = SesionesPruebas.ConAdmin(api);
        var admin = await SesionesPruebas.AdminAsync(conAdmin);
        var operador = await SesionesPruebas.OperadorAsync(api, conAdmin.CreateClient());
        var id = (await Yo(operador)).Id;
        Assert.Equal(HttpStatusCode.OK, (await operador.GetAsync("/api/Lecturas?limite=1")).StatusCode);

        (await admin.PutAsJsonAsync($"/api/Usuarios/{id}", new { activo = false })).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.Unauthorized, (await operador.GetAsync("/api/Lecturas?limite=1")).StatusCode);
    }

    [Fact]
    public async Task RolCambiado_HayQueVolverAIniciarSesion()
    {
        var conAdmin = SesionesPruebas.ConAdmin(api);
        var admin = await SesionesPruebas.AdminAsync(conAdmin);
        var operador = await SesionesPruebas.OperadorAsync(api, conAdmin.CreateClient());
        var id = (await Yo(operador)).Id;

        (await admin.PutAsJsonAsync($"/api/Usuarios/{id}", new { rol = "admin" })).EnsureSuccessStatusCode();

        // Su token dice "operador": ya no coincide con la cuenta
        Assert.Equal(HttpStatusCode.Unauthorized, (await operador.GetAsync("/api/Lecturas?limite=1")).StatusCode);
    }

    [Fact]
    public async Task TokenDeUnaCuentaQueSigueIgual_SigueFuncionando()
    {
        var operador = await SesionesPruebas.OperadorAsync(api);

        Assert.Equal(HttpStatusCode.OK, (await operador.GetAsync("/api/Lecturas?limite=1")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await operador.GetAsync("/api/Riegos?limite=1")).StatusCode);
    }

    [Fact]
    public async Task ElPushQuedaANombreDeQuienInicioSesion_YSeApagaAlDesactivarlo()
    {
        var conAdmin = SesionesPruebas.ConAdmin(api);
        var admin = await SesionesPruebas.AdminAsync(conAdmin);
        var operador = await SesionesPruebas.OperadorAsync(api, conAdmin.CreateClient());
        var yo = await Yo(operador);
        var token = $"ExponentPushToken[{Guid.NewGuid():N}]";

        // La app manda otro correo: no se le cree, se usa el de la sesión
        (await operador.PostAsJsonAsync("/api/Dispositivos/push-token",
            new { token, plataforma = "android", usuario = "otra-persona@x.com", activo = true })).EnsureSuccessStatusCode();

        using (var scope = api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
            Assert.Equal(yo.Email, (await db.DispositivosPush.SingleAsync(d => d.Token == token)).Usuario);
            Assert.Contains(token, await scope.ServiceProvider.GetRequiredService<IAlertaService>().TokensPushParaAlertasAsync());
        }

        (await admin.PutAsJsonAsync($"/api/Usuarios/{yo.Id}", new { activo = false })).EnsureSuccessStatusCode();

        using (var scope = api.Services.CreateScope())
            Assert.DoesNotContain(token, await scope.ServiceProvider.GetRequiredService<IAlertaService>().TokensPushParaAlertasAsync());
    }
}
