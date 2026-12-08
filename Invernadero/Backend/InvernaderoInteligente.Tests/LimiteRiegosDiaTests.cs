using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>Máximo de riegos manuales por día de México (Riego__MaxManualesPorDia, 2), todos los roles, botón y voz.</summary>
public sealed class LimiteRiegosDiaTests : IDisposable
{
    // 5 dic 2026 10:00 en México (UTC-6, sin horario de verano)
    private static readonly DateTimeOffset MananaMexico = new(2026, 12, 5, 16, 0, 0, TimeSpan.Zero);
    private const string Mensaje = "Ya se regó 2 veces hoy. El siguiente riego manual se puede mañana.";

    private readonly ApiPruebas _api = new() { MaxRiegosPorDia = null }; // el valor por defecto de la API
    private readonly IoTHubFalso _hub = new();

    public LimiteRiegosDiaTests() => _api.Tiempo.Fijar(MananaMexico);

    public void Dispose() => _api.Dispose();

    private async Task<HttpClient> Cliente(string rol)
    {
        var (cliente, _) = Comandos.ClienteConHub(_api, _hub);
        await Sesiones.Iniciar(_api, cliente, rol);
        return cliente;
    }

    private static Task<HttpResponseMessage> Regar(HttpClient c) =>
        c.PostAsJsonAsync("/api/Comandos", new { accion = "regar", volumenMl = 180 });

    private static async Task<RiegosManualesHoyDto> Hoy(HttpClient c) =>
        (await c.GetFromJsonAsync<RiegosManualesHoyDto>("/api/Comandos/riegos-manuales-hoy"))!;

    [Fact]
    public void PorDefectoSonDos() => Assert.Equal(2, new RiegoOpciones().MaxManualesPorDia);

    [Fact]
    public async Task AlTercero_409ConMensaje_YNoLlegaALaRaspberry_ParaTodosLosRoles()
    {
        var operador = await Cliente("operador");
        var admin = await Cliente("admin");

        Assert.Equal(HttpStatusCode.OK, (await Regar(operador)).StatusCode);
        Assert.Equal(new RiegosManualesHoyDto(2, 1, 1), await Hoy(operador));
        _api.Tiempo.Adelantar(TimeSpan.FromHours(2));
        Assert.Equal(HttpStatusCode.OK, (await Regar(admin)).StatusCode);

        foreach (var cliente in new[] { operador, admin })
        {
            var resp = await Regar(cliente);
            Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
            var json = await Comandos.Json(resp);
            Assert.Equal(Mensaje, json.GetProperty("detail").GetString());
            Assert.Equal("limite_riegos_dia", json.GetProperty("codigo").GetString());
        }
        Assert.Equal(2, _hub.Acciones.Count(a => a == "regar"));
        Assert.Equal(new RiegosManualesHoyDto(2, 2, 0), await Hoy(operador));

        var bitacora = await Comandos.Bitacora(_api);
        Assert.Equal(2, bitacora.Count(b => b.Accion == "regar" && b.Resultado == "limite" && b.Status == 409));
    }

    [Fact]
    public async Task ElDiaEsElDeMexico_SeLiberaALaMedianocheDeMexico()
    {
        var operador = await Cliente("operador");
        await Regar(operador);
        await Regar(operador);

        // 23:59 en México (05:59 UTC del día siguiente): sigue siendo el mismo día
        _api.Tiempo.Fijar(new DateTimeOffset(2026, 12, 6, 5, 59, 0, TimeSpan.Zero));
        Assert.Equal(HttpStatusCode.Conflict, (await Regar(operador)).StatusCode);

        // 00:01 en México: día nuevo
        _api.Tiempo.Adelantar(TimeSpan.FromMinutes(2));
        Assert.Equal(new RiegosManualesHoyDto(2, 0, 2), await Hoy(operador));
        Assert.Equal(HttpStatusCode.OK, (await Regar(operador)).StatusCode);
    }

    [Fact]
    public async Task VozYBotonCuentanJuntos_YLaVozContestaEnSuIdioma()
    {
        var operador = await Cliente("operador");
        Assert.Equal(HttpStatusCode.OK, (await operador.PostAsync("/api/speech/receive", Comandos.Voz("riega la planta"))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Regar(operador)).StatusCode);

        var es = await operador.PostAsync("/api/speech/receive", Comandos.Voz("riega la planta"));
        Assert.Equal(HttpStatusCode.Conflict, es.StatusCode);
        var jsonEs = await Comandos.Json(es);
        Assert.Equal(Mensaje, jsonEs.GetProperty("detail").GetString());
        Assert.Equal("limite_riegos_dia", jsonEs.GetProperty("codigo").GetString());
        Assert.Equal("regar", jsonEs.GetProperty("accion").GetString());

        var en = await operador.PostAsync("/api/speech/receive", Comandos.Voz("water the plant"));
        Assert.Equal(HttpStatusCode.Conflict, en.StatusCode);
        Assert.Equal("Already watered 2 times today. The next manual watering can be done tomorrow.",
            (await Comandos.Json(en)).GetProperty("detail").GetString());
        Assert.Equal(2, _hub.Acciones.Count(a => a == "regar"));
    }

    [Fact]
    public async Task ElRiegoAutomaticoYLosRechazadosNoCuentan_YDetenerSigue()
    {
        var operador = await Cliente("operador");
        // Riegos que registra la Raspberry (automáticos o manuales): no son comandos de la app, no cuentan
        using (var scope = _api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
            db.Riegos.AddRange(
                new Riego { InvernaderoId = 1, FechaHoraInicio = MananaMexico.UtcDateTime, DuracionSegundos = 20, Origen = "automatico" },
                new Riego { InvernaderoId = 1, FechaHoraInicio = MananaMexico.UtcDateTime, DuracionSegundos = 20, Origen = "automatico" });
            await db.SaveChangesAsync();
        }
        // Si la Raspberry no estaba, el intento tampoco cuenta
        _hub.Desconectada = true;
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await Regar(operador)).StatusCode);
        _hub.Desconectada = false;

        Assert.Equal(new RiegosManualesHoyDto(2, 0, 2), await Hoy(operador));
        Assert.Equal(HttpStatusCode.OK, (await Regar(operador)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await Regar(operador)).StatusCode);
        // Con el límite alcanzado, detener sigue funcionando
        Assert.Equal(HttpStatusCode.OK,
            (await operador.PostAsJsonAsync("/api/Comandos", new { accion = "detener_riego" })).StatusCode);
    }

    [Fact]
    public async Task ConfigurableConElAppSetting()
    {
        using var api = new ApiPruebas { MaxRiegosPorDia = 1 };
        api.Tiempo.Fijar(MananaMexico);
        var (cliente, _) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, cliente, "operador");

        Assert.Equal(HttpStatusCode.OK, (await Regar(cliente)).StatusCode);
        var resp = await Regar(cliente);
        Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
        Assert.Equal("Ya se regó 1 vez hoy. El siguiente riego manual se puede mañana.",
            (await Comandos.Json(resp)).GetProperty("detail").GetString());
    }

    [Fact]
    public async Task ElVisitanteVeCuantosQuedan()
    {
        var visitante = await Cliente("visitante");
        Assert.Equal(new RiegosManualesHoyDto(2, 0, 2), await Hoy(visitante));
    }

    [Theory]
    [InlineData("2026-12-05T05:59:00Z", "2026-12-04T06:00:00Z")] // 23:59 del 4 en México
    [InlineData("2026-12-05T06:00:00Z", "2026-12-05T06:00:00Z")] // 00:00 del 5
    [InlineData("2026-12-05T23:00:00Z", "2026-12-05T06:00:00Z")]
    public void InicioDelDia_EnMexico(string ahora, string inicio) =>
        Assert.Equal(DateTime.Parse(inicio).ToUniversalTime(),
            EjecutorComandos.InicioDelDiaMexicoUtc(DateTime.Parse(ahora).ToUniversalTime()));
}
