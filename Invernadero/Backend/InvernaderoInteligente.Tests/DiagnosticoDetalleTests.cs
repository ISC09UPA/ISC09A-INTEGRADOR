using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>GET /api/Diagnosticos/{id}: detalle del historial (cualquier rol con sesión).</summary>
public sealed class DiagnosticoDetalleTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private async Task<int> Guardar(string origen)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        var d = new Diagnostico
        {
            InvernaderoId = 1, FechaHora = DateTime.UtcNow, Especie = "Lavanda", ProbabilidadEspecie = 0.91,
            Estado = "sana", ProbabilidadEstado = 0.88, HumedadSuelo = 30, Nivel = "ok",
            Recomendacion = "Planta sana.", Origen = origen
        };
        db.Diagnosticos.Add(d);
        await db.SaveChangesAsync();
        return d.Id;
    }

    [Theory]
    [InlineData("visitante")]
    [InlineData("operador")]
    [InlineData("admin")]
    public async Task CualquierRol_VeElDetalle(string rol)
    {
        var id = await Guardar("camara");
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, rol);

        var d = await cliente.GetFromJsonAsync<DiagnosticoDto>($"/api/Diagnosticos/{id}");

        Assert.NotNull(d);
        Assert.Equal(id, d.Id);
        Assert.Equal("Lavanda", d.Especie);
        Assert.Equal("camara", d.Origen);
        Assert.Equal("ok", d.Nivel);
    }

    [Fact]
    public async Task NoExiste_404()
    {
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "visitante");
        Assert.Equal(HttpStatusCode.NotFound, (await cliente.GetAsync("/api/Diagnosticos/999999")).StatusCode);
    }

    [Fact]
    public async Task SinSesion_401()
    {
        var id = await Guardar("app");
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().GetAsync($"/api/Diagnosticos/{id}")).StatusCode);
    }

    [Fact]
    public async Task HistorialCompleto_AceptaHasta200()
    {
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "visitante");
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync("/api/Diagnosticos?invernaderoId=1&limite=200")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await cliente.GetAsync("/api/Diagnosticos?limite=201")).StatusCode);
    }
}
