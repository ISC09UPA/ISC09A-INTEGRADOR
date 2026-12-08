using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Application.Services;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>Ayudas compartidas: cliente con IoT Hub falso y lectura de la bitácora en la base.</summary>
internal static class Comandos
{
    public static (HttpClient Cliente, IoTHubFalso Hub) ClienteConHub(ApiPruebas api, IoTHubFalso? hub = null)
    {
        hub ??= new IoTHubFalso();
        var cliente = api.WithWebHostBuilder(b => b.ConfigureTestServices(s =>
            s.AddSingleton<IComandosDispositivo>(hub))).CreateClient();
        return (cliente, hub);
    }

    public static async Task<List<Domain.Entities.BitacoraComando>> Bitacora(ApiPruebas api)
    {
        using var scope = api.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
        return await db.BitacoraComandos.AsNoTracking().OrderBy(b => b.Id).ToListAsync();
    }

    public static async Task<JsonElement> Json(HttpResponseMessage resp) =>
        await resp.Content.ReadFromJsonAsync<JsonElement>();

    public static MultipartFormDataContent Voz(string texto) =>
        new() { { new StringContent(texto), "transcription" } };
}

/// <summary>Paro de emergencia: el operador queda detenido hasta que un admin reanuda.</summary>
public sealed class ParoEmergenciaTests
{
    [Fact]
    public async Task DespuesDelParo_OperadorDetenido_HastaQueAdminReanuda()
    {
        using var api = new ApiPruebas();
        var hub = new IoTHubFalso();
        var (operador, _) = Comandos.ClienteConHub(api, hub);
        await Sesiones.Iniciar(api, operador, "operador");
        var (admin, _) = Comandos.ClienteConHub(api, hub);
        await Sesiones.Iniciar(api, admin, "admin");

        // El operador sí puede activar el paro
        Assert.Equal(HttpStatusCode.OK, (await operador.PostAsJsonAsync("/api/Comandos", new { accion = "paro_emergencia" })).StatusCode);

        // Regar, ventilador y lámpara quedan bloqueados para él (y no llegan a la Raspberry)
        foreach (var comando in new object[]
                 {
                     new { accion = "regar" },
                     new { accion = "ventilador", encender = true },
                     new { accion = "lampara", encender = true }
                 })
        {
            var resp = await operador.PostAsJsonAsync("/api/Comandos", comando);
            Assert.Equal(HttpStatusCode.Conflict, resp.StatusCode);
            var json = await Comandos.Json(resp);
            Assert.Equal(EjecutorComandos.MensajeParo, json.GetProperty("detail").GetString());
            Assert.Equal("paro_emergencia", json.GetProperty("codigo").GetString());
        }
        // También por voz
        var voz = await operador.PostAsync("/api/speech/receive", Comandos.Voz("riega la planta"));
        Assert.Equal(HttpStatusCode.Conflict, voz.StatusCode);
        Assert.Equal(EjecutorComandos.MensajeParo, (await Comandos.Json(voz)).GetProperty("detail").GetString());
        Assert.Equal(["paro_emergencia"], hub.Acciones);

        // Detener y repetir el paro siguen permitidos (son seguros)
        Assert.Equal(HttpStatusCode.OK, (await operador.PostAsJsonAsync("/api/Comandos", new { accion = "detener_riego" })).StatusCode);

        // El operador no puede reanudar: modo_auto es de admin
        Assert.Equal(HttpStatusCode.Forbidden,
            (await operador.PostAsJsonAsync("/api/Comandos", new { accion = "modo_auto", activo = true })).StatusCode);

        // Pausar el automático (activo=false) no cuenta como reanudar
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/Comandos", new { accion = "modo_auto", activo = false })).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await operador.PostAsJsonAsync("/api/Comandos", new { accion = "regar" })).StatusCode);

        // El admin reanuda y el operador ya puede regar
        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/Comandos", new { accion = "modo_auto", activo = true })).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await operador.PostAsJsonAsync("/api/Comandos", new { accion = "regar" })).StatusCode);

        var bitacora = await Comandos.Bitacora(api);
        // 3 por botón + 1 por voz + 1 después de pausar (pausar no reanuda)
        Assert.Equal(5, bitacora.Count(b => b.Resultado == "paro"));
        Assert.Contains(bitacora, b => b.Resultado == "paro" && b.Origen == "voz");
    }

    [Fact]
    public async Task Admin_NoQuedaBloqueadoPorElParo()
    {
        using var api = new ApiPruebas();
        var (admin, hub) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, admin, "admin");

        await admin.PostAsJsonAsync("/api/Comandos", new { accion = "paro_emergencia" });

        Assert.Equal(HttpStatusCode.OK, (await admin.PostAsJsonAsync("/api/Comandos", new { accion = "ventilador", encender = true })).StatusCode);
        Assert.Contains("ventilador", hub.Acciones);
    }

    [Theory]
    [InlineData("reanuda el sistema")]
    [InlineData("reanuda después del paro de emergencia")]
    public void Voz_Reanudar_EsModoAutoActivo_NoOtroParo(string texto)
    {
        var resultado = InterpreteComandosVoz.Interpretar(texto);

        Assert.NotNull(resultado);
        Assert.Equal("modo_auto", resultado.Comando.Accion);
        Assert.True(resultado.Comando.Activo);
    }
}

/// <summary>Máximo de riegos manuales por hora (Comandos__MaxRiegosManualesPorHora), botón y voz juntos.</summary>
public sealed class LimiteRiegosManualesTests
{
    [Fact]
    public async Task AlPasarElLimite_429ConMensajeYRetryAfter_YNoRiega()
    {
        using var api = new ApiPruebas { MaxRiegosPorHora = 2 };
        var (cliente, hub) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, cliente, "operador");

        // Uno por botón y otro por voz cuentan para el mismo límite
        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "regar" })).StatusCode);
        api.Tiempo.Adelantar(TimeSpan.FromMinutes(10));
        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsync("/api/speech/receive", Comandos.Voz("riega la planta"))).StatusCode);

        var boton = await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "regar" });
        Assert.Equal(HttpStatusCode.TooManyRequests, boton.StatusCode);
        var json = await Comandos.Json(boton);
        Assert.Contains("Ya se hicieron 2 riegos manuales en la última hora", json.GetProperty("detail").GetString());
        Assert.Contains("Podrás regar de nuevo en 50 min", json.GetProperty("detail").GetString());
        Assert.Equal("limite_riegos", json.GetProperty("codigo").GetString());
        Assert.Equal(3000, json.GetProperty("esperaSegundos").GetInt32());
        Assert.Equal(TimeSpan.FromSeconds(3000), boton.Headers.RetryAfter?.Delta);

        var voz = await cliente.PostAsync("/api/speech/receive", Comandos.Voz("riega la planta"));
        Assert.Equal(HttpStatusCode.TooManyRequests, voz.StatusCode);
        Assert.Equal("limite_riegos", (await Comandos.Json(voz)).GetProperty("codigo").GetString());

        Assert.Equal(2, hub.Acciones.Count(a => a == "regar"));

        // Detener sigue funcionando aunque se llegó al límite
        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "detener_riego" })).StatusCode);

        // Cuando el primero cumple una hora, se libera un lugar
        api.Tiempo.Adelantar(TimeSpan.FromMinutes(51));
        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "regar" })).StatusCode);

        var bitacora = await Comandos.Bitacora(api);
        Assert.Equal(2, bitacora.Count(b => b.Resultado == "limite"));
        Assert.Contains(bitacora, b => b.Resultado == "limite" && b.Origen == "voz" && b.Status == 429);
    }

    [Theory]
    [InlineData(1, "Ya se hizo 1 riego manual en la última hora (el máximo). Podrás regar de nuevo en 50 min. El riego automático sigue funcionando.",
        "Already did 1 manual watering in the last hour (the maximum). You can water again in 50 min; automatic watering keeps working.")]
    [InlineData(2, "Ya se hicieron 2 riegos manuales en la última hora (el máximo). Podrás regar de nuevo en 50 min. El riego automático sigue funcionando.",
        "Already did 2 manual waterings in the last hour (the maximum). You can water again in 50 min; automatic watering keeps working.")]
    public async Task MensajeDelLimite_SingularYPlural_EnEspanolYEnInglesPorVoz(int maximo, string espanol, string ingles)
    {
        using var api = new ApiPruebas { MaxRiegosPorHora = maximo };
        var (cliente, _) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, cliente, "admin");

        for (var i = 0; i < maximo; i++)
            Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "regar" })).StatusCode);
        api.Tiempo.Adelantar(TimeSpan.FromMinutes(10));

        var boton = await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "regar" });
        Assert.Equal(HttpStatusCode.TooManyRequests, boton.StatusCode);
        Assert.Equal(espanol, (await Comandos.Json(boton)).GetProperty("detail").GetString());

        var voz = await cliente.PostAsync("/api/speech/receive", Comandos.Voz("riega la planta"));
        Assert.Equal(HttpStatusCode.TooManyRequests, voz.StatusCode);
        Assert.Equal(espanol, (await Comandos.Json(voz)).GetProperty("detail").GetString());

        var en = await cliente.PostAsync("/api/speech/receive", Comandos.Voz("water the plant"));
        Assert.Equal(HttpStatusCode.TooManyRequests, en.StatusCode);
        Assert.Equal(ingles, (await Comandos.Json(en)).GetProperty("detail").GetString());
    }

    [Fact]
    public void MensajeLimiteHora_SingularYPlural()
    {
        Assert.StartsWith("Ya se hizo 1 riego manual en la última hora", EjecutorComandos.MensajeLimiteHora(1, 5));
        Assert.StartsWith("Ya se hicieron 2 riegos manuales en la última hora", EjecutorComandos.MensajeLimiteHora(2, 5));
    }

    [Theory]
    [InlineData(1, 1)]
    [InlineData(60, 1)]
    [InlineData(61, 2)]
    [InlineData(3000, 50)]
    public void MinutosParaRegar_HaciaArriba(int segundos, int minutos) =>
        Assert.Equal(minutos, EjecutorComandos.MinutosParaRegar(segundos));

    [Fact]
    public async Task RiegosRechazadosPorLaRaspberry_NoCuentan()
    {
        using var api = new ApiPruebas { MaxRiegosPorHora = 1 };
        var hub = new IoTHubFalso { Desconectada = true };
        var (cliente, _) = Comandos.ClienteConHub(api, hub);
        await Sesiones.Iniciar(api, cliente, "operador");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "regar" })).StatusCode);
        hub.Desconectada = false;
        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsJsonAsync("/api/Comandos", new { accion = "regar" })).StatusCode);

        var bitacora = await Comandos.Bitacora(api);
        Assert.Equal(["no_disponible", "ok"], bitacora.Select(b => b.Resultado));
    }
}

/// <summary>GET /api/Bitacora: solo admin, paginada, con los rechazados.</summary>
public sealed class BitacoraTests
{
    [Fact]
    public async Task RegistraEjecutadosYRechazados_ConUsuarioOrigenYParametros()
    {
        using var api = new ApiPruebas();
        var (visitante, _) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, visitante, "visitante");
        var (operador, _) = Comandos.ClienteConHub(api);
        var idOperador = await Sesiones.Iniciar(api, operador, "operador");

        await visitante.PostAsJsonAsync("/api/Comandos", new { accion = "regar" });                // sin permiso (rol)
        await operador.PostAsJsonAsync("/api/Comandos", new { accion = "umbral", humedadMinima = 40 }); // sin permiso (admin)
        await operador.PostAsJsonAsync("/api/Comandos", new { accion = "lampara" });              // ok, encender=auto
        await operador.PostAsync("/api/speech/receive", Comandos.Voz("apaga el ventilador"));      // ok por voz
        await operador.PostAsJsonAsync("/api/Comandos", new { accion = "estado" });               // no se registra

        var b = await Comandos.Bitacora(api);
        Assert.Equal(4, b.Count);
        Assert.Equal(("regar", "sin_permiso", "visitante", 403), (b[0].Accion, b[0].Resultado, b[0].Rol, b[0].Status));
        Assert.Contains("visitante", b[0].Mensaje);
        Assert.Equal(("umbral", "sin_permiso", "humedadMinima=40"), (b[1].Accion, b[1].Resultado, b[1].Parametros));
        Assert.Equal(("lampara", "ok", "encender=auto", "app", idOperador), (b[2].Accion, b[2].Resultado, b[2].Parametros, b[2].Origen, b[2].UsuarioId));
        Assert.Equal(("ventilador", "ok", "encender=false", "voz"), (b[3].Accion, b[3].Resultado, b[3].Parametros, b[3].Origen));
        Assert.All(b, x => Assert.Equal("Ana", x.Usuario));
    }

    [Fact]
    public async Task Get_SoloAdmin_Paginado_MasRecientePrimero()
    {
        using var api = new ApiPruebas();
        var (admin, _) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, admin, "admin");
        foreach (var accion in new[] { "detener_riego", "paro_emergencia", "regar" })
        {
            await admin.PostAsJsonAsync("/api/Comandos", new { accion });
            api.Tiempo.Adelantar(TimeSpan.FromSeconds(1));
        }

        var pagina1 = (await admin.GetFromJsonAsync<PaginaDto<BitacoraComandoDto>>("/api/Bitacora?pagina=1&tamano=2"))!;
        Assert.Equal(3, pagina1.Total);
        Assert.Equal(["regar", "paro_emergencia"], pagina1.Elementos.Select(e => e.Accion));
        var pagina2 = (await admin.GetFromJsonAsync<PaginaDto<BitacoraComandoDto>>("/api/Bitacora?pagina=2&tamano=2"))!;
        Assert.Equal(["detener_riego"], pagina2.Elementos.Select(e => e.Accion));

        var filtrada = (await admin.GetFromJsonAsync<PaginaDto<BitacoraComandoDto>>("/api/Bitacora?accion=regar"))!;
        Assert.Equal(1, filtrada.Total);

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync("/api/Bitacora?tamano=101")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.GetAsync("/api/Bitacora?pagina=0")).StatusCode);
    }

    [Theory]
    [InlineData("visitante")]
    [InlineData("operador")]
    public async Task Get_NoAdmin_403(string rol)
    {
        using var api = new ApiPruebas();
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, rol);

        Assert.Equal(HttpStatusCode.Forbidden, (await cliente.GetAsync("/api/Bitacora")).StatusCode);
    }

    [Fact]
    public async Task Get_SinSesion_401()
    {
        using var api = new ApiPruebas();
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().GetAsync("/api/Bitacora")).StatusCode);
    }

    [Fact]
    public void Esquema_BitacoraComandos_Idempotente()
    {
        var sql = EsquemaSqlServer.BitacoraComandos;
        Assert.Contains("IF OBJECT_ID(N'[BitacoraComandos]', N'U') IS NULL", sql);
        Assert.Contains("IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_BitacoraComandos_FechaHora'", sql);
        Assert.Contains("IX_BitacoraComandos_Accion_Resultado_FechaHora", sql);
    }

    [Fact]
    public void Parametros_FormatoEstable_ReanudarCoincideConElServicio()
    {
        Assert.Equal(Infrastructure.Services.BitacoraComandosService.ParametrosReanudar,
            EjecutorComandos.Parametros(new ComandoDto { Accion = "modo_auto", Activo = true }));
        Assert.Null(EjecutorComandos.Parametros(new ComandoDto { Accion = "regar" }));
    }
}
