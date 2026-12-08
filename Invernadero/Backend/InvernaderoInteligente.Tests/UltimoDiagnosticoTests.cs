using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>GET /api/Diagnosticos/ultimo?origen=camara: Inicio muestra la planta del invernadero, no la última foto del teléfono.</summary>
public sealed class UltimoDiagnosticoTests : IDisposable
{
    private readonly ApiPruebas _api = new();
    private int _minutos;

    public void Dispose() => _api.Dispose();

    private async Task Diagnostico(string especie, string origen)
    {
        using var scope = _api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        db.Diagnosticos.Add(new Diagnostico
        {
            InvernaderoId = 1,
            FechaHora = DateTime.UtcNow.AddHours(-1).AddMinutes(++_minutos),
            Especie = especie,
            Origen = origen,
        });
        await db.SaveChangesAsync();
    }

    private async Task<HttpClient> Cliente()
    {
        var cliente = _api.CreateClient();
        await Sesiones.Iniciar(_api, cliente, "visitante");
        return cliente;
    }

    [Fact]
    public async Task ConOrigenCamara_IgnoraLasFotosDelTelefono()
    {
        var c = await Cliente();
        Assert.Equal(HttpStatusCode.NotFound, (await c.GetAsync("/api/Diagnosticos/ultimo?invernaderoId=1&origen=camara")).StatusCode);

        await Diagnostico("Burrito", "camara");
        await Diagnostico("Lavanda", "app");

        var camara = await c.GetFromJsonAsync<DiagnosticoDto>("/api/Diagnosticos/ultimo?invernaderoId=1&origen=camara");
        Assert.Equal(("Burrito", "camara"), (camara!.Especie, camara.Origen));

        // Sin origen, como antes: el más reciente de cualquiera
        var cualquiera = await c.GetFromJsonAsync<DiagnosticoDto>("/api/Diagnosticos/ultimo?invernaderoId=1");
        Assert.Equal("Lavanda", cualquiera!.Especie);

        // El historial sigue trayendo los dos; con origen, solo ese
        Assert.Equal(2, (await c.GetFromJsonAsync<List<DiagnosticoDto>>("/api/Diagnosticos?invernaderoId=1"))!.Count);
        var telefono = await c.GetFromJsonAsync<List<DiagnosticoDto>>("/api/Diagnosticos?invernaderoId=1&origen=app");
        Assert.Equal("Lavanda", Assert.Single(telefono!).Especie);
    }

    [Fact]
    public async Task OrigenDesconocido_400()
    {
        var c = await Cliente();
        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/Diagnosticos/ultimo?origen=rpi")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.GetAsync("/api/Diagnosticos?origen=rpi")).StatusCode);
    }
}
