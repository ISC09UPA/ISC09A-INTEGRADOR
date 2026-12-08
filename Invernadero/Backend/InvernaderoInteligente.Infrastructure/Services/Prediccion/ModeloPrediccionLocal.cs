using System.Globalization;
using System.Text.Json;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using Microsoft.Extensions.Logging;
using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;

namespace InvernaderoInteligente.Infrastructure.Services.Prediccion;

/// <summary>ML/modelos/onnx/modelo.json (lo genera ML/exportar_onnx.py).</summary>
public sealed class ModeloMetadatos
{
    public string Version { get; set; } = "";
    public string? Entrenado { get; set; }
    public double HorizonteCrecimientoDias { get; set; } = 7;
    public double AlturaMaximaCm { get; set; } = 45;
    public double HumedadMinima { get; set; } = 35;
    public double UmbralMinimo { get; set; } = 30;
    public double UmbralMaximo { get; set; } = 50;
    public double HumedadObjetivo { get; set; } = 60;
    public Dictionary<string, List<string>> Variables { get; set; } = [];
    public Dictionary<string, string?> Normalizadores { get; set; } = [];
    /// <summary>"float" (árboles) o "double" (Ridge): tipo de entrada de cada .onnx.</summary>
    public Dictionary<string, string> TiposEntrada { get; set; } = [];
}

/// <summary>
/// El mismo modelo del endpoint de Azure ML (invernadero-prediccion), convertido a ONNX y corrido dentro de la API
/// con ONNX Runtime. Reproduce score.run: mismas variables, mismos modelos, mismo umbral sugerido y misma respuesta.
/// Los archivos se publican junto a la API en ModeloPrediccion/ (ver el .csproj de la API).
/// </summary>
public sealed class ModeloPrediccionLocal : IDisposable
{
    public static string CarpetaPorDefecto => Path.Combine(AppContext.BaseDirectory, "ModeloPrediccion");

    private static readonly string[] Modelos = ["riego_horas", "riego_agua_24h", "crecimiento_altura", "crecimiento_hojas"];
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    private readonly string _carpeta;
    private readonly ILogger<ModeloPrediccionLocal> _logger;
    private readonly Lazy<(ModeloMetadatos Metadatos, Dictionary<string, InferenceSession> Sesiones)?> _cargado;

    public ModeloPrediccionLocal(ILogger<ModeloPrediccionLocal> logger, string? carpeta = null)
    {
        _carpeta = carpeta ?? CarpetaPorDefecto;
        _logger = logger;
        _cargado = new(Cargar, LazyThreadSafetyMode.ExecutionAndPublication);
    }

    /// <summary>Están los archivos del modelo (se publican con la API).</summary>
    public bool Disponible => File.Exists(Path.Combine(_carpeta, "modelo.json")) &&
                              Modelos.All(m => File.Exists(Path.Combine(_carpeta, $"{m}.onnx")));

    private (ModeloMetadatos, Dictionary<string, InferenceSession>)? Cargar()
    {
        if (!Disponible)
            return null;
        try
        {
            var metadatos = JsonSerializer.Deserialize<ModeloMetadatos>(
                File.ReadAllText(Path.Combine(_carpeta, "modelo.json")), Json)!;
            var opciones = new SessionOptions { IntraOpNumThreads = 1, InterOpNumThreads = 1 };
            var sesiones = Modelos.ToDictionary(m => m, m => new InferenceSession(Path.Combine(_carpeta, $"{m}.onnx"), opciones));
            _logger.LogInformation("Modelo de predicción local {Version} cargado de {Carpeta}", metadatos.Version, _carpeta);
            return (metadatos, sesiones);
        }
        catch (Exception ex) when (ex is IOException or JsonException or OnnxRuntimeException)
        {
            _logger.LogError(ex, "No se pudo cargar el modelo de predicción local de {Carpeta}", _carpeta);
            return null;
        }
    }

    public PrediccionDto Predecir(DatosDemoPrediccion.Historial historial)
    {
        var (modelo, sesiones) = _cargado.Value
            ?? throw new ServicioIaNoDisponibleException("El modelo de predicción local no está disponible en el servidor.");

        var (filaRiego, filaCrecimiento) = VariablesPrediccion.Calcular(historial, modelo);

        double Aplicar(string nombre, VariablesPrediccion.Fila fila, IReadOnlyDictionary<string, double>? cambios = null)
        {
            double Valor(string c) => cambios is not null && cambios.TryGetValue(c, out var v) ? v : fila[c];
            var x = modelo.Variables[nombre].Select(Valor).ToArray();
            var valor = Correr(sesiones[nombre], modelo.TiposEntrada.GetValueOrDefault(nombre, "double"), x);
            return modelo.Normalizadores.GetValueOrDefault(nombre) is { } normalizador ? valor * Valor(normalizador) : valor;
        }

        var horas = Math.Max(0, Aplicar("riego_horas", filaRiego));
        var agua = Math.Max(0, Aplicar("riego_agua_24h", filaRiego));
        var crecimiento = Math.Max(0, Aplicar("crecimiento_altura", filaCrecimiento));
        var hojas = Math.Max(0, Aplicar("crecimiento_hojas", filaCrecimiento));
        var altura = filaCrecimiento["altura_cm"];
        var momento = filaRiego.Momento.AddTicks((long)(horas * TimeSpan.TicksPerHour));

        return new PrediccionDto
        {
            ModeloVersion = modelo.Version,
            MomentoDatos = Formato(filaRiego.Momento),
            HorasHastaProximoRiego = Redondear(horas, 1),
            MomentoProximoRiego = Formato(momento),
            AguaEstimada24hMl = Redondear(agua, 0),
            HorizonteDias = modelo.HorizonteCrecimientoDias,
            CrecimientoEstimadoCm = Redondear(crecimiento, 2),
            AlturaEstimadaCm = Redondear(altura + crecimiento, 1),
            HojasNuevasEstimadas = Redondear(hojas, 1),
            UmbralSugeridoPct = UmbralSugerido(modelo, filaCrecimiento, (f, c) => Aplicar("crecimiento_altura", f, c)),
        };
    }

    /// <summary>
    /// predecir.umbral_sugerido: el umbral (30–50 %) con el que el modelo predice más crecimiento, suponiendo que la
    /// humedad media oscila entre el umbral y 60 % y que no hay horas de estrés. Si apenas cambia (&lt; 0.1 cm), el actual.
    /// </summary>
    private static double UmbralSugerido(ModeloMetadatos modelo, VariablesPrediccion.Fila fila,
        Func<VariablesPrediccion.Fila, IReadOnlyDictionary<string, double>, double> predecir)
    {
        var evaluados = new List<(double Umbral, double Crecimiento)>();
        for (var umbral = modelo.UmbralMinimo; umbral < modelo.UmbralMaximo + 0.1; umbral += 1.0)
        {
            evaluados.Add((umbral, predecir(fila, new Dictionary<string, double>
            {
                ["humedad_suelo_media_7d"] = (umbral + modelo.HumedadObjetivo) / 2.0,
                ["horas_estres_7d"] = 0.0
            })));
        }
        var mejor = evaluados[0];
        foreach (var e in evaluados.Skip(1))
            if (e.Crecimiento > mejor.Crecimiento)
                mejor = e; // max() de Python: el primero entre empates
        var peor = evaluados.Min(e => e.Crecimiento);
        return mejor.Crecimiento - peor < 0.1 ? modelo.HumedadMinima : Redondear(mejor.Umbral, 1);
    }

    private static double Correr(InferenceSession sesion, string tipo, double[] x)
    {
        var entrada = sesion.InputMetadata.Keys.First();
        NamedOnnxValue valor = tipo == "float"
            ? NamedOnnxValue.CreateFromTensor(entrada, new DenseTensor<float>(x.Select(v => (float)v).ToArray(), [1, x.Length]))
            : NamedOnnxValue.CreateFromTensor(entrada, new DenseTensor<double>(x, [1, x.Length]));
        using var resultado = sesion.Run([valor]);
        return resultado.First().Value switch
        {
            Tensor<float> f => f.GetValue(0),
            Tensor<double> d => d.GetValue(0),
            var otro => throw new InvalidOperationException($"Salida inesperada del modelo: {otro?.GetType().Name}")
        };
    }

    /// <summary>round() de Python (al par en empates).</summary>
    private static double Redondear(double valor, int decimales) => Math.Round(valor, decimales, MidpointRounding.ToEven);

    private static string Formato(DateTime fecha) => fecha.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    public void Dispose()
    {
        if (_cargado.IsValueCreated && _cargado.Value is { } c)
            foreach (var s in c.Sesiones.Values)
                s.Dispose();
    }
}
