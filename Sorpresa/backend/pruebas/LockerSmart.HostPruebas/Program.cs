// Host local de pruebas de LockerSmart.
//
// Levanta la API REAL (mismos endpoints, servicios y worker de eventos) en
// http://0.0.0.0:<puerto> sustituyendo solo la infraestructura de Azure:
//   - Azure SQL         -> SQLite en un archivo temporal (esquema con EnsureCreated)
//   - Blob Storage      -> memoria
//   - Service Bus       -> puente con una Raspberry simulada: raspberry/pruebas/puente_pi.py
//                          ejecuta device_agent.py real con hardware falso
//   - Azure Face        -> deshabilitado (FaceRecognition:Enabled=false)
//   - Custom Vision     -> con CV_MOCK_URL=<url> usa un Custom Vision simulado (login facial)
//
// Uso:  dotnet run --project backend/pruebas/LockerSmart.HostPruebas -- [puerto]
// Admin sembrado: lockeradmin / Admin#Pruebas2026   Lockers: L-01 (con Pi simulada), L-02, L-03
//
// Rutas solo de pruebas (simulan acciones físicas en la Raspberry):
//   POST /__pi/devolver   puerta abierta -> cerrada vacía  (DevolucionConfirmada)
//   POST /__pi/ocupar     objeto dentro                     (PresenciaDetectada)
//   POST /__pi/falla      lecturas inválidas persistentes   (Falla)
//   POST /__pi/latido     latido de la Raspberry (locker en línea)
//   GET  /__pi/resultados resultados del worker (completado / dead-letter)
//   GET  /__pi/correos    correos "enviados" (recuperación de contraseña)
using System.Collections.Concurrent;
using System.Data.Common;
using System.Diagnostics;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Azure.Messaging.ServiceBus;
using LockerSmart.API.Endpoints;
using LockerSmart.Application.DTOs;
using LockerSmart.Application.Interfaces;
using LockerSmart.Infrastructure.Data;
using LockerSmart.Infrastructure.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.EntityFrameworkCore.Infrastructure;

var puerto = args.Length > 0 && int.TryParse(args[0], out var p) ? p : 5106;
var raizRepo = BuscarRaizSorpresa();
var rutaPuente = Path.Combine(raizRepo, "raspberry", "pruebas", "puente_pi.py");
// Un archivo por puerto: permite dos hosts a la vez (p. ej. :5106 y el de Custom Vision en :5107).
var rutaDb = Path.Combine(Path.GetTempPath(), $"lockersmart_pruebas_{puerto}.db");
var cadena = $"Data Source={rutaDb}";

// Esquema limpio en cada arranque.
var opciones = new DbContextOptionsBuilder<AppDbContext>()
    .UseSqlite(cadena).AddInterceptors(new SqlServerASqlite()).Options;
await using (var db = new AppDbContext(opciones))
{
    await db.Database.EnsureDeletedAsync();
    await db.Database.EnsureCreatedAsync();
}

var pi = new RaspberrySimulada(rutaPuente, "L-01");
var fabrica = new Fabrica(cadena, pi);
fabrica.UseKestrel(puerto);
fabrica.StartServer();
pi.Servicios = fabrica.Services;

Console.WriteLine($"API de pruebas escuchando en http://0.0.0.0:{puerto}  (Ctrl+C para salir)");
Console.WriteLine($"Base SQLite: {rutaDb}");
var fin = new TaskCompletionSource();
Console.CancelKeyPress += (_, e) => { e.Cancel = true; fin.TrySetResult(); };
await fin.Task;
await fabrica.DisposeAsync();
pi.Dispose();

static string BuscarRaizSorpresa()
{
    var dir = new DirectoryInfo(AppContext.BaseDirectory);
    while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "raspberry", "pruebas", "puente_pi.py")))
        dir = dir.Parent;
    return dir?.FullName ?? throw new InvalidOperationException("No se encontró la carpeta Sorpresa.");
}

sealed class Fabrica(string cadena, RaspberrySimulada pi) : WebApplicationFactory<FaceLoginForm>
{
    protected override void ConfigureWebHost(IWebHostBuilder b)
    {
        b.UseEnvironment("Development");
        var valores = new Dictionary<string, string>
        {
            ["ConnectionStrings:DefaultConnection"] = cadena,
            ["Jwt:Key"] = "clave-solo-para-pruebas-locales-0123456789-abcdef",
            ["Jwt:Issuer"] = "LockerSmart",
            ["Jwt:Audience"] = "LockerSmartUsers",
            ["Admin:Username"] = "lockeradmin",
            ["Admin:Password"] = "Admin#Pruebas2026",
            ["DatabaseInitializer:Enabled"] = "true",
            ["FaceRecognition:Enabled"] = "false",
            ["Workers:ServiceBusEvents:Enabled"] = "false",
            ["Workers:CommandExpiration:Enabled"] = "true",
            ["Workers:CommandExpiration:TimeoutMinutes"] = "2",
            ["Workers:RentaExpiration:Enabled"] = "true",
            ["Cors:AllowedOrigins:0"] = "http://localhost:8081",
            ["Cors:AllowedOrigins:1"] = "http://127.0.0.1:8081",
            // Las suites hacen muchos logins seguidos desde la misma IP.
            ["Seguridad:LimiteAuthPorMinuto"] = Environment.GetEnvironmentVariable("LIMITE_AUTH") ?? "1000",
            ["ExpoPush:Enabled"] = "false",
            ["Rentas:TarifaPorHora"] = "15",
        };
        // Custom Vision simulado (pruebas/custom_vision.test.mjs): CV_MOCK_URL apunta a un servidor falso.
        if (Environment.GetEnvironmentVariable("CV_MOCK_URL") is { Length: > 0 } cv)
        {
            valores["FaceRecognition:Enabled"] = "true";
            valores["FaceRecognition:Proveedor"] = "CustomVision";
            valores["CustomVision:PredictionEndpoint"] = cv;
            valores["CustomVision:PredictionKey"] = "clave-prediccion-falsa";
            valores["CustomVision:ProjectId"] = "proyecto-prueba";
            valores["CustomVision:PublishedName"] = "produccion";
            valores["CustomVision:TrainingEndpoint"] = cv;
            valores["CustomVision:TrainingKey"] = "clave-entrenamiento-falsa";
        }
        foreach (var (k, v) in valores) b.UseSetting(k, v);

        b.ConfigureTestServices(s =>
        {
            foreach (var d in s.Where(d =>
                         d.ServiceType == typeof(DbContextOptions<AppDbContext>) ||
                         d.ServiceType == typeof(DbContextOptions) ||
                         (d.ServiceType.IsGenericType &&
                          d.ServiceType.GetGenericArguments().Contains(typeof(AppDbContext)) &&
                          d.ServiceType.Name.StartsWith("IDbContextOptionsConfiguration"))).ToList())
                s.Remove(d);
            s.AddDbContext<AppDbContext>(o => o.UseSqlite(cadena).AddInterceptors(new SqlServerASqlite()));
            s.AddSingleton<IBlobStorageService, BlobEnMemoria>();
            s.AddSingleton<IDeviceMessagingService>(pi);
            s.AddSingleton<IStartupFilter>(new RutasPi(pi));
            s.AddSingleton<IEnviadorCorreo>(CorreoEnMemoria.Instancia);
        });
    }
}

/// <summary>Quita el prefijo N'...' de SQL Server en el filtro del índice único.</summary>
sealed class SqlServerASqlite : DbCommandInterceptor
{
    static void Ajustar(DbCommand c)
    {
        if (c.CommandText.Contains("CREATE UNIQUE INDEX", StringComparison.OrdinalIgnoreCase))
            c.CommandText = c.CommandText.Replace("N'", "'");
    }

    public override InterceptionResult<int> NonQueryExecuting(DbCommand c, CommandEventData e, InterceptionResult<int> r)
    { Ajustar(c); return r; }

    public override ValueTask<InterceptionResult<int>> NonQueryExecutingAsync(DbCommand c, CommandEventData e,
        InterceptionResult<int> r, CancellationToken ct = default)
    { Ajustar(c); return ValueTask.FromResult(r); }
}

sealed class BlobEnMemoria : IBlobStorageService
{
    private readonly ConcurrentDictionary<string, byte[]> _blobs = new();

    public async Task<string> UploadAsync(Stream content, string contentType, CancellationToken ct = default)
    {
        using var ms = new MemoryStream();
        await content.CopyToAsync(ms, ct);
        var nombre = $"usuarios/{Guid.NewGuid():N}{(contentType == "image/png" ? ".png" : ".jpg")}";
        _blobs[nombre] = ms.ToArray();
        return nombre;
    }

    public Task<string> CreateReadSasUrlAsync(string blobName, TimeSpan validity, CancellationToken ct = default) =>
        Task.FromResult($"https://blob.pruebas.local/{blobName}?sig=pruebas");

    public Task DeleteAsync(string blobName, CancellationToken ct = default)
    {
        _blobs.TryRemove(blobName, out _);
        return Task.CompletedTask;
    }
}

/// <summary>Sustituye Service Bus: entrega comandos a device_agent.py y procesa sus eventos con el worker real.</summary>
sealed class RaspberrySimulada : IDeviceMessagingService, IDisposable
{
    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);
    private readonly Process _proceso;
    private readonly SemaphoreSlim _turno = new(1, 1);
    public IServiceProvider? Servicios { get; set; }
    public ConcurrentQueue<object> Resultados { get; } = new();

    public RaspberrySimulada(string rutaPuente, string codigo)
    {
        var python = Environment.GetEnvironmentVariable("PYTHON") ??
                     (OperatingSystem.IsWindows() ? "python" : "python3");
        var info = new ProcessStartInfo(python, $"\"{rutaPuente}\" {codigo}")
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            StandardOutputEncoding = Encoding.UTF8,
            WorkingDirectory = Path.GetDirectoryName(Path.GetDirectoryName(rutaPuente))!,
        };
        info.Environment["PYTHONIOENCODING"] = "utf-8";
        info.Environment["PYTHONUTF8"] = "1";
        _proceso = Process.Start(info) ?? throw new InvalidOperationException("No se pudo iniciar puente_pi.py");
        _proceso.ErrorDataReceived += (_, e) => { if (e.Data is not null) Console.Error.WriteLine("[pi] " + e.Data); };
        _proceso.BeginErrorReadLine();
    }

    public Task EnviarComandoAsync(DeviceCommandMessage command, CancellationToken ct = default)
    {
        var body = JsonSerializer.Serialize(command, Web);
        // Como Service Bus: el endpoint responde 202 y la Raspberry contesta después.
        _ = Task.Run(async () =>
        {
            // Latencia típica de Service Bus (envío + recepción en la Pi); configurable.
            await Task.Delay(int.TryParse(Environment.GetEnvironmentVariable("PI_RETARDO_MS"), out var ms) ? ms : 400);
            await EjecutarAsync(new JsonObject { ["op"] = "comando", ["body"] = body });
        });
        return Task.CompletedTask;
    }

    public async Task<JsonArray> EjecutarAsync(JsonObject orden)
    {
        await _turno.WaitAsync();
        JsonNode? respuesta;
        try
        {
            await _proceso.StandardInput.WriteLineAsync(orden.ToJsonString());
            await _proceso.StandardInput.FlushAsync();
            var linea = await _proceso.StandardOutput.ReadLineAsync()
                        ?? throw new InvalidOperationException("La Raspberry simulada terminó.");
            respuesta = JsonNode.Parse(linea);
        }
        finally { _turno.Release(); }

        var salida = new JsonArray();
        if (respuesta?["error"] is { } error) Console.Error.WriteLine("[pi] error: " + error);
        foreach (var evento in respuesta?["eventos"]?.AsArray() ?? [])
        {
            var json = evento!.ToJsonString();
            var resultado = await ProcesarEventoAsync(json);
            var item = new JsonObject { ["evento"] = JsonNode.Parse(json), ["resultado"] = resultado };
            Resultados.Enqueue(JsonNode.Parse(item.ToJsonString())!);
            salida.Add(item);
            Console.WriteLine($"[pi] {evento["tipo"]} -> {resultado}");
        }
        return salida;
    }

    /// <summary>Invoca el HandleMessageAsync privado del AzureServiceBusEventsWorker real.</summary>
    private async Task<string> ProcesarEventoAsync(string json)
    {
        var sp = Servicios ?? throw new InvalidOperationException("Host no iniciado");
        // ActivatorUtilities inyecta también el notificador WebSocket registrado en la API.
        var worker = ActivatorUtilities.CreateInstance<AzureServiceBusEventsWorker>(sp);
        var metodo = typeof(AzureServiceBusEventsWorker).GetMethod(
            "HandleMessageAsync", BindingFlags.Instance | BindingFlags.NonPublic)!;
        var mensaje = ServiceBusModelFactory.ServiceBusReceivedMessage(
            body: BinaryData.FromString(json), messageId: Guid.NewGuid().ToString("N"), deliveryCount: 1);
        var receptor = new ReceptorFalso();
        var args = new ProcessMessageEventArgs(mensaje, receptor, CancellationToken.None);
        await (Task)metodo.Invoke(worker, [args])!;
        return receptor.Resultado;
    }

    public void Dispose()
    {
        try { _proceso.StandardInput.Close(); _proceso.WaitForExit(3000); } catch { }
        if (!_proceso.HasExited) _proceso.Kill();
    }
}

sealed class ReceptorFalso : ServiceBusReceiver
{
    public string Resultado { get; private set; } = "sin-resolver";

    public override Task CompleteMessageAsync(ServiceBusReceivedMessage message, CancellationToken cancellationToken = default)
    { Resultado = "completado"; return Task.CompletedTask; }

    public override Task AbandonMessageAsync(ServiceBusReceivedMessage message,
        IDictionary<string, object>? propertiesToModify = null, CancellationToken cancellationToken = default)
    { Resultado = "abandonado (reintento)"; return Task.CompletedTask; }

    public override Task DeadLetterMessageAsync(ServiceBusReceivedMessage message, string deadLetterReason,
        string? deadLetterErrorDescription = null, CancellationToken cancellationToken = default)
    { Resultado = $"dead-letter: {deadLetterReason} - {deadLetterErrorDescription}"; return Task.CompletedTask; }

    public override Task DeadLetterMessageAsync(ServiceBusReceivedMessage message,
        IDictionary<string, object>? propertiesToModify = null, CancellationToken cancellationToken = default)
    { Resultado = "dead-letter"; return Task.CompletedTask; }
}

sealed class RutasPi(RaspberrySimulada pi) : IStartupFilter
{
    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(async (ctx, siguiente) =>
        {
            var ruta = ctx.Request.Path.Value ?? "";
            if (!ruta.StartsWith("/__pi/", StringComparison.Ordinal)) { await siguiente(); return; }
            var op = ruta["/__pi/".Length..];
            if (op == "resultados")
            {
                await ctx.Response.WriteAsJsonAsync(pi.Resultados.ToArray());
                return;
            }
            if (op == "correos")
            {
                await ctx.Response.WriteAsJsonAsync(CorreoEnMemoria.Instancia.Enviados.ToArray());
                return;
            }
            if (!HttpMethods.IsPost(ctx.Request.Method) || op is not ("devolver" or "ocupar" or "falla" or "latido"))
            {
                ctx.Response.StatusCode = 404;
                return;
            }
            var salida = await pi.EjecutarAsync(new JsonObject { ["op"] = op });
            ctx.Response.ContentType = "application/json";
            await ctx.Response.WriteAsync(salida.ToJsonString());
        });
        next(app);
    };
}

/// <summary>Correo falso: guarda los mensajes (GET /__pi/correos) para probar la recuperación de contraseña.</summary>
sealed class CorreoEnMemoria : IEnviadorCorreo
{
    public static readonly CorreoEnMemoria Instancia = new();
    public ConcurrentQueue<object> Enviados { get; } = new();
    public bool Configurado => true;
    public Task EnviarAsync(string para, string asunto, string texto, CancellationToken ct = default)
    {
        Enviados.Enqueue(new { para, asunto, texto });
        return Task.CompletedTask;
    }
}
