using System.Net;
using System.Net.Http.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>Una alerta por episodio: no se repite hasta que el valor vuelve a la normalidad y falla otra vez.</summary>
public sealed class AlertasEpisodioTests : IDisposable
{
    private readonly ApiPruebas _api = new();
    private static int _invernadero = 500;
    private readonly int _id = Interlocked.Increment(ref _invernadero);

    public void Dispose() => _api.Dispose();

    private DateTime Ahora => _api.Tiempo.GetUtcNow().UtcDateTime;

    private async Task Lectura(string tipo, double valor, DateTime? fecha = null)
    {
        using var scope = _api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<IAlertaService>().EvaluarLecturaAsync(new LecturaSensor
        {
            SensorId = "S", Tipo = tipo, Valor = valor, Unidad = "%", InvernaderoId = _id, FechaHora = fecha ?? Ahora
        });
    }

    private async Task<List<Alerta>> Alertas(string tipo)
    {
        using var scope = _api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        return await db.Alertas.AsNoTracking().Where(a => a.Tipo == tipo && a.InvernaderoId == _id).OrderBy(a => a.Id).ToListAsync();
    }

    /// <summary>Avanza el reloj como lo haría la Raspberry mandando lecturas.</summary>
    private void Pasan(int minutos) => _api.Tiempo.Adelantar(TimeSpan.FromMinutes(minutos));

    [Fact]
    public async Task SinAgua_UnaSolaAlertaMientrasDure_AunqueSigaHorasAsi()
    {
        for (var i = 0; i < 12; i++) // 6 horas de lecturas cada 30 min con el depósito vacío
        {
            await Lectura("nivel_deposito", 3);
            Pasan(30);
        }

        var alerta = Assert.Single(await Alertas("deposito_vacio"));
        Assert.Null(alerta.ResueltaEn); // sigue abierta
    }

    [Fact]
    public async Task SinAgua_SeRellena_YVuelveAVaciarse_EsOtroEpisodio()
    {
        await Lectura("nivel_deposito", 3);
        Pasan(10);
        await Lectura("nivel_deposito", 80); // lo rellenaron
        Pasan(10);
        await Lectura("nivel_deposito", 4);  // se vació otra vez

        var alertas = await Alertas("deposito_vacio");
        Assert.Equal(2, alertas.Count);
        Assert.NotNull(alertas[0].ResueltaEn);
        Assert.Null(alertas[1].ResueltaEn);
    }

    [Fact]
    public async Task Margen_UnValorQueBailaJuntoAlUmbral_NoMandaVariasAlertas()
    {
        // Mínimo 10 %: 11 % todavía no es "normal" (hace falta 15 %)
        foreach (var nivel in new double[] { 9, 11, 9, 12, 8, 14, 9 })
        {
            await Lectura("nivel_deposito", nivel);
            Pasan(5);
        }
        Assert.Single(await Alertas("deposito_vacio"));

        await Lectura("nivel_deposito", 15);
        Assert.NotNull(Assert.Single(await Alertas("deposito_vacio")).ResueltaEn);
    }

    [Fact]
    public async Task Flotador_AbreYCierraElMismoEpisodioDeSinAgua()
    {
        await Lectura("flotador_vacio", 1);
        await Lectura("nivel_deposito", 2);   // mismo episodio aunque lo diga otro sensor
        Assert.Single(await Alertas("deposito_vacio"));

        await Lectura("flotador_vacio", 0);
        Assert.NotNull(Assert.Single(await Alertas("deposito_vacio")).ResueltaEn);
    }

    /// <summary>Guarda la lectura como la Function (POST /api/Lecturas → LecturaService), que también evalúa la alerta.</summary>
    private async Task LecturaGuardada(string tipo, double valor)
    {
        using var scope = _api.Services.CreateScope();
        await scope.ServiceProvider.GetRequiredService<ILecturaService>().CrearAsync(new CrearLecturaDto
        {
            SensorId = $"S-{tipo}", Tipo = tipo, Valor = valor, Unidad = "%", InvernaderoId = _id, FechaHora = Ahora
        });
        Pasan(1);
    }

    [Fact]
    public async Task ConSensorDeNivel_ElFlotadorEnCeroNoCierra_LoDecideElNivelConSuMargen()
    {
        await LecturaGuardada("nivel_deposito", 9);
        await LecturaGuardada("flotador_vacio", 1);
        await LecturaGuardada("nivel_deposito", 11);
        await LecturaGuardada("flotador_vacio", 0); // hay nivel reciente: no cierra
        Assert.Null(Assert.Single(await Alertas("deposito_vacio")).ResueltaEn);
        await LecturaGuardada("nivel_deposito", 9);
        await LecturaGuardada("flotador_vacio", 1);

        var alerta = Assert.Single(await Alertas("deposito_vacio"));
        Assert.Null(alerta.ResueltaEn);

        // Solo el nivel con su margen (15 %) cierra el episodio
        await LecturaGuardada("nivel_deposito", 15);
        Assert.NotNull(Assert.Single(await Alertas("deposito_vacio")).ResueltaEn);
    }

    [Fact]
    public async Task SinSensorDeNivelReciente_ElFlotadorEnCeroSiCierra()
    {
        await LecturaGuardada("nivel_deposito", 9);
        Pasan(10); // el sensor de nivel dejó de mandar hace más de 5 min
        await LecturaGuardada("flotador_vacio", 1);
        await LecturaGuardada("flotador_vacio", 0);

        Assert.NotNull(Assert.Single(await Alertas("deposito_vacio")).ResueltaEn);
    }

    [Theory]
    [InlineData("humedad_suelo", "estres_hidrico", 20, 32, 36)]  // mínimo 30 %, normal desde 35 %
    [InlineData("temperatura", "temperatura_alta", 35, 31.5, 30.5)] // máximo 32 °C, normal desde 31 °C
    public async Task HumedadYTemperatura_PorEpisodio(string sensor, string tipo, double malo, double casi, double normal)
    {
        await Lectura(sensor, malo);
        Pasan(30);
        await Lectura(sensor, malo);
        await Lectura(sensor, casi);  // todavía dentro del margen
        Pasan(30);
        await Lectura(sensor, malo);
        Assert.Single(await Alertas(tipo));

        await Lectura(sensor, normal);
        Pasan(30);
        await Lectura(sensor, malo);

        Assert.Equal(2, (await Alertas(tipo)).Count);
    }

    [Fact]
    public async Task LecturaVieja_NiAbreNiCierraEpisodios()
    {
        await Lectura("nivel_deposito", 3, Ahora.AddHours(-2));
        Assert.Empty(await Alertas("deposito_vacio"));

        await Lectura("nivel_deposito", 3);
        await Lectura("nivel_deposito", 90, Ahora.AddHours(-2)); // respaldo viejo que llega tarde
        Assert.Null(Assert.Single(await Alertas("deposito_vacio")).ResueltaEn);
    }

    [Fact]
    public async Task RaspberrySinDatos_UnaPorDesconexion_YSeCierraAlVolver()
    {
        using (var scope = _api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
            db.Lecturas.Add(new LecturaSensor { SensorId = "S", Tipo = "luz", Valor = 1, Unidad = "lx", InvernaderoId = _id, FechaHora = Ahora });
            await db.SaveChangesAsync();
        }

        async Task Revisar()
        {
            using var scope = _api.Services.CreateScope();
            await scope.ServiceProvider.GetRequiredService<IAlertaService>().RevisarSinDatosAsync();
        }

        Pasan(10);
        await Revisar();
        Pasan(30);
        await Revisar();
        Assert.Single(await Alertas("dispositivo_desconectado"));

        // Vuelve a mandar datos: el episodio termina
        using (var scope = _api.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
            db.Lecturas.Add(new LecturaSensor { SensorId = "S", Tipo = "luz", Valor = 2, Unidad = "lx", InvernaderoId = _id, FechaHora = Ahora });
            await db.SaveChangesAsync();
        }
        await Revisar();
        Assert.NotNull(Assert.Single(await Alertas("dispositivo_desconectado")).ResueltaEn);
    }

    [Fact]
    public async Task RiegoRealizado_CadaRiegoAvisa_YNaceResuelto()
    {
        using var scope = _api.Services.CreateScope();
        var alertas = scope.ServiceProvider.GetRequiredService<IAlertaService>();
        for (var i = 0; i < 3; i++)
            await alertas.EvaluarRiegoAsync(new Riego { InvernaderoId = _id, FechaHoraInicio = Ahora, DuracionSegundos = 8, Origen = "manual" });

        var riegos = await Alertas("riego_realizado");
        Assert.Equal(3, riegos.Count);
        Assert.All(riegos, a => Assert.NotNull(a.ResueltaEn));
    }

    [Fact]
    public void Esquema_Idempotente_YLasViejasQuedanResueltas()
    {
        var sql = EsquemaSqlServer.AlertasEpisodios;
        Assert.Contains("IF COL_LENGTH(N'Alertas', N'ResueltaEn') IS NULL", sql);
        Assert.Contains("UPDATE [Alertas] SET [ResueltaEn] = [FechaHora] WHERE [ResueltaEn] IS NULL", sql);
        Assert.Contains("IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'UX_Alertas_Abierta'", sql);
        Assert.Contains("IF OBJECT_ID(N'[AlertasLeidas]', N'U') IS NULL", sql);
    }
}

/// <summary>Marcar como leída es de cada usuario.</summary>
public sealed class AlertasLeidasPorUsuarioTests : IDisposable
{
    private readonly ApiPruebas _api = new();

    public void Dispose() => _api.Dispose();

    private async Task<int> CrearAlerta(string titulo)
    {
        using var scope = _api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        var alerta = new Alerta { Tipo = "riego_realizado", Nivel = "info", Titulo = titulo, Mensaje = "m", InvernaderoId = 1, ResueltaEn = DateTime.UtcNow };
        db.Alertas.Add(alerta);
        await db.SaveChangesAsync();
        return alerta.Id;
    }

    private static async Task<Dictionary<int, AlertaDto>> Ver(HttpClient c, string consulta = "") =>
        (await c.GetFromJsonAsync<List<AlertaDto>>($"/api/Alertas{consulta}"))!.ToDictionary(a => a.Id);

    [Fact]
    public async Task MarcarLeida_NoLaMarcaParaLosDemas()
    {
        var a1 = await CrearAlerta("uno");
        var a2 = await CrearAlerta("dos");
        var ana = _api.CreateClient();
        await Sesiones.Iniciar(_api, ana, "operador");
        var beto = _api.CreateClient();
        await Sesiones.Iniciar(_api, beto, "visitante");

        Assert.Equal(HttpStatusCode.NoContent, (await ana.PostAsync($"/api/Alertas/{a1}/leida", null)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await ana.PostAsync($"/api/Alertas/{a1}/leida", null)).StatusCode); // repetir no falla

        var deAna = await Ver(ana);
        var deBeto = await Ver(beto);
        Assert.True(deAna[a1].Leida);
        Assert.False(deAna[a2].Leida);
        Assert.False(deBeto[a1].Leida);

        var noLeidasBeto = await Ver(beto, "?soloNoLeidas=true");
        Assert.Contains(a1, noLeidasBeto.Keys);
        Assert.DoesNotContain(a1, (await Ver(ana, "?soloNoLeidas=true")).Keys);
    }

    [Fact]
    public async Task MarcarTodas_SoloLasDelUsuario()
    {
        var a1 = await CrearAlerta("uno");
        var ana = _api.CreateClient();
        await Sesiones.Iniciar(_api, ana, "admin");
        var beto = _api.CreateClient();
        await Sesiones.Iniciar(_api, beto, "operador");

        var resp = await ana.PostAsync("/api/Alertas/leidas", null);
        Assert.Equal(HttpStatusCode.OK, resp.StatusCode);
        Assert.True((await Ver(ana))[a1].Leida);
        Assert.False((await Ver(beto))[a1].Leida);

        // La segunda vez ya no hay nada que marcar
        var otra = await (await ana.PostAsync("/api/Alertas/leidas", null)).Content.ReadFromJsonAsync<System.Text.Json.JsonElement>();
        Assert.Equal(0, otra.GetProperty("marcadas").GetInt32());
    }

    [Fact]
    public async Task MarcarLeida_AlertaQueNoExiste_404()
    {
        var ana = _api.CreateClient();
        await Sesiones.Iniciar(_api, ana, "visitante");
        Assert.Equal(HttpStatusCode.NotFound, (await ana.PostAsync("/api/Alertas/999999/leida", null)).StatusCode);
    }

    [Fact]
    public async Task AlBorrarUnUsuario_SeBorranSusLeidas()
    {
        var a1 = await CrearAlerta("uno");
        var ana = _api.CreateClient();
        var idAna = await Sesiones.Iniciar(_api, ana, "visitante");
        await ana.PostAsync($"/api/Alertas/{a1}/leida", null);
        var admin = _api.CreateClient();
        await Sesiones.Iniciar(_api, admin, "admin");

        Assert.Equal(HttpStatusCode.NoContent, (await admin.DeleteAsync($"/api/Usuarios/{idAna}")).StatusCode);

        using var scope = _api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        Assert.False(await db.AlertasLeidas.AnyAsync(l => l.UsuarioId == idAna));
    }
}
