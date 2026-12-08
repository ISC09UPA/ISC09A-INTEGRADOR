using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>Lecturas de hace días no se muestran como actuales ni se usan en el diagnóstico.</summary>
public sealed class LecturasViejasTests : IDisposable
{
    private readonly ApiPruebas _api = new();

    public void Dispose() => _api.Dispose();

    private DateTime Ahora => _api.Tiempo.GetUtcNow().UtcDateTime;

    private async Task Guardar(params LecturaSensor[] lecturas)
    {
        using var scope = _api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        db.Lecturas.AddRange(lecturas);
        await db.SaveChangesAsync();
    }

    private static LecturaSensor Lectura(int invernadero, string tipo, double valor, DateTime fecha) =>
        new() { SensorId = $"S-{tipo}", Tipo = tipo, Valor = valor, Unidad = "%", InvernaderoId = invernadero, FechaHora = fecha };

    private static async Task<List<LecturaActualDto>> Actuales(WebApplicationFactory<Program> fabrica, ApiPruebas api, int invernadero)
    {
        var cliente = fabrica.CreateClient();
        await Sesiones.Iniciar(api, cliente, "visitante");
        return (await cliente.GetFromJsonAsync<List<LecturaActualDto>>($"/api/Lecturas/actuales?invernaderoId={invernadero}"))!;
    }

    [Fact]
    public async Task Actuales_TraenAntiguedad_YSoloLoRecienteEsVigente()
    {
        await Guardar(
            Lectura(1, "humedad_suelo", 100, Ahora.AddDays(-2)),        // como la del 30 de noviembre
            Lectura(1, "temperatura", 23.7, Ahora.AddMinutes(-6)),     // pasó los 5 minutos
            Lectura(1, "luz", 800, Ahora.AddMinutes(-4)),              // reciente
            Lectura(1, "nivel_deposito", 50, Ahora.AddSeconds(30)));   // reloj de la Pi adelantado

        var porTipo = (await Actuales(_api, _api, 1)).ToDictionary(l => l.Tipo);

        Assert.False(porTipo["humedad_suelo"].Vigente);
        Assert.InRange(porTipo["humedad_suelo"].AntiguedadSegundos, 2 * 86400 - 5, 2 * 86400 + 5);
        Assert.False(porTipo["temperatura"].Vigente);
        Assert.InRange(porTipo["temperatura"].AntiguedadSegundos, 355, 365);
        Assert.True(porTipo["luz"].Vigente);
        Assert.InRange(porTipo["luz"].AntiguedadSegundos, 235, 245);
        Assert.True(porTipo["nivel_deposito"].Vigente);
        Assert.Equal(0, porTipo["nivel_deposito"].AntiguedadSegundos);
        Assert.All(porTipo.Values, l => Assert.Equal(5, l.MinutosVigencia));
        // El valor sigue llegando (la app decide mostrar "—" con "última hace X")
        Assert.Equal(100, porTipo["humedad_suelo"].Valor);
    }

    [Fact]
    public async Task Vigencia_SeConfiguraConLecturasMinutosVigencia()
    {
        var fabrica = _api.WithWebHostBuilder(b => b.UseSetting("Lecturas:MinutosVigencia", "10"));
        await Guardar(Lectura(2, "temperatura", 23.7, Ahora.AddMinutes(-6)));

        var lectura = Assert.Single(await Actuales(fabrica, _api, 2));

        Assert.True(lectura.Vigente);
        Assert.Equal(10, lectura.MinutosVigencia);
    }

    [Fact]
    public async Task ConElTiempo_UnaLecturaDejaDeSerVigente()
    {
        await Guardar(Lectura(3, "luz", 500, Ahora));
        Assert.True(Assert.Single(await Actuales(_api, _api, 3)).Vigente);

        _api.Tiempo.Adelantar(TimeSpan.FromMinutes(5) + TimeSpan.FromSeconds(1));

        Assert.False(Assert.Single(await Actuales(_api, _api, 3)).Vigente);
    }

    // ── Diagnóstico ───────────────────────────────────────────────────────

    private sealed class ClasificadorFalso : IClasificadorImagenes
    {
        public bool EspeciesConfigurado => true;
        public bool EstadoConfigurado => true;
        public Task<ResultadoClasificacion?> ClasificarEspecieAsync(byte[] imagen, CancellationToken ct = default) =>
            Task.FromResult<ResultadoClasificacion?>(new ResultadoClasificacion("Albahaca", 0.9));
        public Task<ResultadoClasificacion?> ClasificarEstadoAsync(byte[] imagen, CancellationToken ct = default) =>
            Task.FromResult<ResultadoClasificacion?>(new ResultadoClasificacion("sana", 0.9));
    }

    private async Task<DiagnosticoDto> Diagnosticar(int invernadero)
    {
        var fabrica = _api.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddSingleton<IClasificadorImagenes>(new ClasificadorFalso())));
        using var scope = fabrica.Services.CreateScope();
        return await scope.ServiceProvider.GetRequiredService<IDiagnosticoService>()
            .AnalizarAsync([1, 2, 3], new CrearDiagnosticoDto { InvernaderoId = invernadero });
    }

    [Fact]
    public async Task Diagnostico_NoUsaHumedadDeSueloVieja()
    {
        await Guardar(Lectura(10, "humedad_suelo", 20, Ahora.AddMinutes(-6)));

        var diagnostico = await Diagnosticar(10);

        Assert.Null(diagnostico.HumedadSuelo);
        Assert.DoesNotContain("20 %", diagnostico.Recomendacion);
        Assert.DoesNotContain("Conviene regar", diagnostico.Recomendacion);
    }

    [Fact]
    public async Task Diagnostico_UsaHumedadDeSueloReciente()
    {
        await Guardar(Lectura(11, "humedad_suelo", 20, Ahora.AddMinutes(-4)));

        var diagnostico = await Diagnosticar(11);

        Assert.Equal(20, diagnostico.HumedadSuelo);
        Assert.Contains("Conviene regar", diagnostico.Recomendacion);
    }
}
