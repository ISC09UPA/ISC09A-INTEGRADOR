using InvernaderoInteligente.Infrastructure.Configuracion;

namespace InvernaderoInteligente.Tests;

public class RevisionConfiguracionTests
{
    private const string JwtValida = "una-llave-jwt-de-prueba-de-32-bytes!!";

    /// <summary>Configuración completa y válida (valores falsos de prueba).</summary>
    private static Dictionary<string, string?> Completa() => new()
    {
        ["ConnectionStrings:Invernadero"] = "Server=x;Database=y",
        ["Database:Provider"] = "SqlServer",
        ["TelemetriaApi:ApiKey"] = "llave-telemetria",
        ["Auth:JwtKey"] = JwtValida,
        ["Auth:AdminPassword"] = "admin-prueba",
        ["IoTHub:Key"] = Convert.ToBase64String(new byte[32]),
        ["AzureMl:ScoringUri"] = "https://ml.example.com/score",
        ["AzureMl:Key"] = "k",
        ["CustomVision:PredictionEndpoint"] = "https://cv.example.com/",
        ["CustomVision:PredictionKey"] = "k",
        ["CustomVision:Especies:ProjectId"] = "p1",
        ["CustomVision:Especies:PublishedName"] = "n1",
        ["CustomVision:Estado:ProjectId"] = "p2",
        ["CustomVision:Estado:PublishedName"] = "n2",
        ["Fotos:BlobUrl"] = "https://cuenta.blob.core.windows.net",
        ["AzureSpeech:Key"] = "k",
        ["AzureSpeech:Region"] = "southcentralus",
        ["AzureMaps:Key"] = "k",
        ["AcsEmail:ConnectionString"] = "endpoint=https://x;accesskey=y",
        ["AcsEmail:Remitente"] = "DoNotReply@x.azurecomm.net",
        ["Cors:AllowedOrigins"] = "http://localhost:8081"
    };

    private static IReadOnlyList<EstadoServicio> Revisar(Dictionary<string, string?> valores) =>
        RevisionConfiguracion.Revisar(clave => valores.GetValueOrDefault(clave));

    private static EstadoServicio Servicio(IReadOnlyList<EstadoServicio> estados, string nombre) =>
        Assert.Single(estados, s => s.Servicio == nombre);

    [Fact]
    public void ConfiguracionCompleta_TodoConfigurado()
    {
        Assert.All(Revisar(Completa()), s => Assert.True(s.Configurado, $"{s.Servicio}: {string.Join(", ", s.Faltantes)}"));
    }

    [Fact]
    public void SinNada_FaltanLasTresObligatorias()
    {
        var obligatorias = Revisar([])
            .Where(s => s.Importancia == Importancia.Obligatoria)
            .ToList();

        Assert.Equal(3, obligatorias.Count);
        Assert.All(obligatorias, s => Assert.False(s.Configurado));
    }

    [Fact]
    public void Faltantes_UsanNombreDeAppServiceYNuncaElValor()
    {
        var valores = Completa();
        valores["Auth:JwtKey"] = "corta-y-secreta";

        var jwt = Servicio(Revisar(valores), "Inicio de sesión (JWT)");

        var faltante = Assert.Single(jwt.Faltantes);
        Assert.StartsWith("Auth__JwtKey", faltante);
        Assert.DoesNotContain("corta-y-secreta", faltante);
    }

    [Fact]
    public void BaseDeDatos_ExigeProveedorSqlServer()
    {
        var valores = Completa();
        valores["Database:Provider"] = "Sqlite";

        Assert.False(Servicio(Revisar(valores), "Base de datos").Configurado);
    }

    [Fact]
    public void IoTHub_LlaveQueNoEsBase64_NoCuentaComoConfigurada()
    {
        var valores = Completa();
        valores["IoTHub:Key"] = "esto no es base64";

        var iot = Servicio(Revisar(valores), "Comandos a la Raspberry");

        Assert.Equal(Importancia.Opcional, iot.Importancia);
        Assert.Contains("Base64", Assert.Single(iot.Faltantes));
    }

    [Fact]
    public void AzureMl_ExigeUrlHttps()
    {
        var valores = Completa();
        valores["AzureMl:ScoringUri"] = "http://ml.example.com/score";

        Assert.False(Servicio(Revisar(valores), Prediccion).Configurado);
    }

    private const string Prediccion = "Predicción (endpoint de Azure ML, opcional)";

    [Fact]
    public void AzureMl_SinEndpoint_NoFaltaNada_PorqueCorreElModeloLocal()
    {
        var valores = Completa();
        valores.Remove("AzureMl:ScoringUri");
        valores.Remove("AzureMl:Key");

        var prediccion = Servicio(Revisar(valores), Prediccion);
        Assert.True(prediccion.Configurado);
        Assert.Empty(prediccion.Faltantes);
    }

    [Fact]
    public void AzureMl_AMedias_PideLaOtraVariable()
    {
        var valores = Completa();
        valores.Remove("AzureMl:Key");

        Assert.Contains(Servicio(Revisar(valores), Prediccion).Faltantes, f => f.Contains("AzureMl__Key"));
    }

    [Fact]
    public void Speech_AceptaEndpointEnLugarDeRegion()
    {
        var valores = Completa();
        valores.Remove("AzureSpeech:Region");
        valores["AzureSpeech:Endpoint"] = "https://speech.example.com";

        Assert.True(Servicio(Revisar(valores), "Voz (Azure Speech)").Configurado);
    }

    [Fact]
    public void FaltaUnServicioOpcional_NoAfectaALosObligatorios()
    {
        var valores = Completa();
        valores.Remove("AzureMaps:Key");

        var estados = Revisar(valores);

        Assert.False(Servicio(estados, "Mapa de viveros (Azure Maps)").Configurado);
        Assert.All(estados.Where(s => s.Importancia == Importancia.Obligatoria), s => Assert.True(s.Configurado));
    }
}
