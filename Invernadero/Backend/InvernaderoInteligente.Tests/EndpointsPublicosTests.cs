using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace InvernaderoInteligente.Tests;

/// <summary>
/// Todo pide sesión salvo esta lista. Si agregas un endpoint público a propósito, agrégalo aquí con su motivo;
/// si la prueba falla sin que lo hayas querido, te faltó [Authorize] o sobra un [AllowAnonymous].
/// </summary>
public sealed partial class EndpointsPublicosTests(ApiPruebas api) : IClassFixture<ApiPruebas>
{
    private static readonly HashSet<string> Publicos =
    [
        // Entrar y crear cuenta (con límite por IP)
        "POST api/Auth/login",
        "POST api/Auth/registro",
        "POST api/Auth/verificar",
        "POST api/Auth/reenviar-codigo",
        "POST api/Auth/olvide-contrasena",
        "POST api/Auth/restablecer-contrasena",
        // Apagar el push de un teléfono cuando su sesión ya venció (solo afecta a ese token)
        "POST api/Dispositivos/push-token/baja",
        // Solo dicen si el servicio está configurado (true/false), sin datos
        "GET api/Comandos/estado",
        "GET api/speech/estado",
        "GET api/Alertas/estado",
        "GET api/Predicciones/estado",
        "GET api/Viveros/estado",
        // La Function de ingesta: sin sesión, pero con X-Api-Key (ApiKeyMiddleware)
        "POST api/Lecturas",
        "POST api/Riegos",
        // La Raspberry sube la foto de la cámara: también con X-Api-Key
        "POST api/Fotos",
        // Health check de App Service: solo ok / degradado / error
        "* /salud",
        // OpenAPI: solo se mapea en desarrollo
        "GET /openapi/{documentName}.json"
    ];

    private static IEnumerable<(string Clave, string Metodo, string Patron, bool Anonimo)> Endpoints(IServiceProvider servicios) =>
        servicios.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>()
            .SelectMany(e =>
            {
                var metodos = e.Metadata.GetMetadata<HttpMethodMetadata>()?.HttpMethods ?? ["*"];
                var anonimo = e.Metadata.GetMetadata<IAllowAnonymous>() is not null;
                var patron = e.RoutePattern.RawText ?? "";
                return metodos.Select(m => ($"{m} {patron}", m, patron, anonimo));
            });

    [Fact]
    public void SoloLaListaPermitidaEsPublica()
    {
        var anonimos = Endpoints(api.Services).Where(e => e.Anonimo).Select(e => e.Clave).ToHashSet();

        Assert.Empty(anonimos.Except(Publicos)); // abierto sin estar en la lista
        Assert.Empty(Publicos.Except(anonimos)); // la lista tiene algo que ya no existe o ya no es público
    }

    [Fact]
    public async Task SinSesion_TodoLoDemasResponde401()
    {
        var cliente = api.CreateClient();
        var protegidos = Endpoints(api.Services).Where(e => !e.Anonimo).ToList();
        Assert.NotEmpty(protegidos);

        var abiertos = new List<string>();
        foreach (var (clave, metodo, patron, _) in protegidos)
        {
            var ruta = "/" + Parametro().Replace(patron.TrimStart('/'), "1");
            using var peticion = new HttpRequestMessage(new HttpMethod(metodo == "*" ? "GET" : metodo), ruta);
            if (metodo is "POST" or "PUT")
                peticion.Content = new StringContent("{}", Encoding.UTF8, "application/json");
            var resp = await cliente.SendAsync(peticion);
            if (resp.StatusCode != HttpStatusCode.Unauthorized)
                abiertos.Add($"{clave} -> {(int)resp.StatusCode}");
        }

        Assert.Empty(abiertos);
    }

    [Theory]
    [InlineData("/api/Lecturas")]
    [InlineData("/api/Lecturas/actuales")]
    [InlineData("/api/Lecturas/diario")]
    [InlineData("/api/Lecturas/exportar.csv")]
    [InlineData("/api/Riegos")]
    public async Task LoQueAntesEraPublico_PideSesion_YConSesionResponde(string ruta)
    {
        var cliente = api.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await cliente.GetAsync(ruta)).StatusCode);

        await Sesiones.Iniciar(api, cliente, "visitante");
        Assert.Equal(HttpStatusCode.OK, (await cliente.GetAsync(ruta)).StatusCode);
    }

    [Theory]
    [InlineData("POST", "/api/Predicciones")]
    [InlineData("GET", "/api/Viveros?lat=21.88&lon=-102.29")]
    [InlineData("GET", "/api/Viveros/teselas/1/1/1.png")]
    public async Task LoQueGastaAzure_SinSesion_401(string metodo, string ruta)
    {
        using var peticion = new HttpRequestMessage(new HttpMethod(metodo), ruta);
        if (metodo == "POST")
            peticion.Content = JsonContent.Create(new { mediciones = Array.Empty<object>() });

        Assert.Equal(HttpStatusCode.Unauthorized, (await api.CreateClient().SendAsync(peticion)).StatusCode);
    }

    /// <summary>{id:int}, {z:int:range(0,20)}... → 1.</summary>
    [GeneratedRegex(@"\{[^}]+\}")]
    private static partial Regex Parametro();
}

/// <summary>Los POST de la Function siguen pidiendo X-Api-Key cuando está configurada (siempre en producción).</summary>
public sealed class ApiKeyFunctionTests : IDisposable
{
    private const string Llave = "llave-de-la-function-de-pruebas";
    private readonly ApiPruebas _api = new();
    private readonly HttpClient _cliente;

    public ApiKeyFunctionTests() =>
        _cliente = _api.WithWebHostBuilder(b => b.UseSetting("TelemetriaApi:ApiKey", Llave)).CreateClient();

    public void Dispose() => _api.Dispose();

    private static object Lectura() => new
    {
        sensorId = $"S-{Guid.NewGuid():N}"[..20], tipo = "humedad_suelo", valor = 40.0, unidad = "%",
        invernaderoId = 1, fechaHora = DateTime.UtcNow
    };

    private static MultipartFormDataContent Foto()
    {
        var jpeg = new ByteArrayContent([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]);
        jpeg.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("image/jpeg");
        return new MultipartFormDataContent { { jpeg, "foto", "foto.jpg" }, { new StringContent("1"), "invernaderoId" } };
    }

    [Fact]
    public async Task SinLlave_401()
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await _cliente.PostAsJsonAsync("/api/Lecturas", Lectura())).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _cliente.PostAsJsonAsync("/api/Riegos", new { })).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await _cliente.PostAsync("/api/Fotos", Foto())).StatusCode);
    }

    [Fact]
    public async Task FotoDeLaRaspberry_ConLlave_SeGuarda()
    {
        using var peticion = new HttpRequestMessage(HttpMethod.Post, "/api/Fotos") { Content = Foto() };
        peticion.Headers.Add("X-Api-Key", Llave);

        Assert.Equal(HttpStatusCode.Created, (await _cliente.SendAsync(peticion)).StatusCode);
    }

    [Fact]
    public async Task LlaveIncorrecta_401_AunqueTengaSesion()
    {
        await Sesiones.Iniciar(_api, _cliente, "admin");
        using var peticion = new HttpRequestMessage(HttpMethod.Post, "/api/Lecturas") { Content = JsonContent.Create(Lectura()) };
        peticion.Headers.Add("X-Api-Key", "otra-llave");

        Assert.Equal(HttpStatusCode.Unauthorized, (await _cliente.SendAsync(peticion)).StatusCode);
    }

    [Fact]
    public async Task ConLlave_GuardaLaLectura()
    {
        using var peticion = new HttpRequestMessage(HttpMethod.Post, "/api/Lecturas") { Content = JsonContent.Create(Lectura()) };
        peticion.Headers.Add("X-Api-Key", Llave);

        Assert.Equal(HttpStatusCode.Created, (await _cliente.SendAsync(peticion)).StatusCode);
    }
}

/// <summary>Límite por usuario y por endpoint en lo que gasta cuota de Azure (RateLimit__AzurePorMinuto).</summary>
public sealed class LimiteAzureTests
{
    private static async Task<HttpStatusCode> Predecir(HttpClient c) =>
        (await c.PostAsJsonAsync("/api/Predicciones", new { mediciones = Array.Empty<object>() })).StatusCode;

    [Fact]
    public async Task CadaUsuarioTieneSuCupo_YCadaEndpointElSuyo()
    {
        using var api = new ApiPruebas { AzurePorMinuto = 2 };
        var ana = api.CreateClient();
        await Sesiones.Iniciar(api, ana, "visitante");
        var beto = api.CreateClient();
        await Sesiones.Iniciar(api, beto, "visitante");

        Assert.NotEqual(HttpStatusCode.TooManyRequests, await Predecir(ana));
        Assert.NotEqual(HttpStatusCode.TooManyRequests, await Predecir(ana));
        var tercera = await ana.PostAsJsonAsync("/api/Predicciones", new { mediciones = Array.Empty<object>() });
        Assert.Equal(HttpStatusCode.TooManyRequests, tercera.StatusCode);
        Assert.Contains("demasiadas solicitudes", (await Comandos.Json(tercera)).GetProperty("detail").GetString());

        // Otro usuario no se ve afectado, ni otro endpoint del mismo usuario
        Assert.NotEqual(HttpStatusCode.TooManyRequests, await Predecir(beto));
        Assert.NotEqual(HttpStatusCode.TooManyRequests,
            (await ana.GetAsync("/api/Viveros?lat=21.88&lon=-102.29")).StatusCode);
    }

    [Fact]
    public async Task Voz_TambienTieneLimite()
    {
        using var api = new ApiPruebas { AzurePorMinuto = 1 };
        var (cliente, _) = Comandos.ClienteConHub(api);
        await Sesiones.Iniciar(api, cliente, "operador");

        Assert.Equal(HttpStatusCode.OK, (await cliente.PostAsync("/api/speech/receive", Comandos.Voz("estado"))).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await cliente.PostAsync("/api/speech/receive", Comandos.Voz("estado"))).StatusCode);
    }

    [Fact]
    public async Task Diagnosticos_TambienTieneLimite()
    {
        using var api = new ApiPruebas { AzurePorMinuto = 1 };
        var cliente = api.CreateClient();
        await Sesiones.Iniciar(api, cliente, "visitante");

        static MultipartFormDataContent Foto() => new() { { new ByteArrayContent([1, 2, 3]), "imagen", "x.jpg" } };
        Assert.NotEqual(HttpStatusCode.TooManyRequests, (await cliente.PostAsync("/api/Diagnosticos", Foto())).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await cliente.PostAsync("/api/Diagnosticos", Foto())).StatusCode);
    }
}
