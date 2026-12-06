using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using AlimentadorInteligente.Application;
using AlimentadorInteligente.Infrastructure;
using Azure;
using Azure.Messaging.ServiceBus;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddControllers();
builder.Services.AddOpenApi();
builder.Services.AddHttpClient<IAzureServices, AzureServices>(http => http.Timeout = TimeSpan.FromSeconds(30));
builder.Logging.AddFilter("System.Net.Http.HttpClient", LogLevel.None);
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? [];
builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
{
    if (origins.Length > 0) policy.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod();
}));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(_ =>
        RateLimitPartition.GetConcurrencyLimiter("azure", _ => new ConcurrencyLimiterOptions { PermitLimit = 2, QueueLimit = 0 }));
});
var app = builder.Build();
if (!double.TryParse(app.Configuration["Recognition:MinimumConfidence"] ?? "0.90",
    System.Globalization.CultureInfo.InvariantCulture, out var minimum) || !double.IsFinite(minimum) || minimum is < 0 or > 1)
    throw new InvalidOperationException("Recognition__MinimumConfidence debe estar entre 0 y 1.");

// Los errores externos no se imprimen: podrían contener URLs o credenciales.
app.Use(async (context, next) =>
{
    try { await next(context); }
    catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested) { }
    catch (Exception exception)
    {
        var (status, message) = exception switch
        {
            ServiceProblem problem => (problem.Status, problem.Message),
            OperationCanceledException => (504, "Azure tardó demasiado en responder. Reintenta más tarde."),
            HttpRequestException => (502, "No se pudo conectar con Azure. Revisa red y configuración."),
            RequestFailedException => (502, "Azure rechazó la operación. Revisa permisos y configuración del recurso."),
            ServiceBusException => (502, "Service Bus no pudo recibir la orden. Revisa conexión, permisos y cola."),
            _ => (500, "No se pudo completar la operación. Revisa la configuración del servidor.")
        };
        context.Response.StatusCode = status;
        await context.Response.WriteAsJsonAsync(new { error = message });
    }
});
app.UseCors();
app.Use(async (context, next) =>
{
    if (context.Request.Path == "/health") { await next(context); return; }
    var expected = app.Configuration["Security:ApiKey"];
    if (string.IsNullOrWhiteSpace(expected))
    {
        context.Response.StatusCode = 503;
        await context.Response.WriteAsJsonAsync(new { error = "Configura Security__ApiKey en el servidor." });
        return;
    }
    var supplied = context.Request.Headers["X-Api-Key"].ToString();
    if (!CryptographicOperations.FixedTimeEquals(SHA256.HashData(Encoding.UTF8.GetBytes(expected)), SHA256.HashData(Encoding.UTF8.GetBytes(supplied))))
    {
        context.Response.StatusCode = 401;
        await context.Response.WriteAsJsonAsync(new { error = "Acceso no autorizado." });
        return;
    }
    await next(context);
});
app.UseRateLimiter();
app.MapGet("/health", () => Results.Ok(new { status = "up" }));
app.MapOpenApi();
app.MapControllers();
app.Run();
