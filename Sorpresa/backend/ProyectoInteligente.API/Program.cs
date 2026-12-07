using System.Text;
using System.Text.Json.Serialization;
using LockerSmart.API.Endpoints;
using LockerSmart.API.Infraestructura;
using LockerSmart.API.TiempoReal;
using LockerSmart.Application.Interfaces;
using LockerSmart.Infrastructure.Data;
using LockerSmart.Infrastructure.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

const string CorsPolicyName = "Default";

var builder = WebApplication.CreateBuilder(args);

// En Azure App Service, escribe los ILogger en los archivos que lee el Log Stream.
// En local no se activa para no generar archivos fuera del proyecto.
if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WEBSITE_SITE_NAME")))
    builder.Logging.AddAzureWebAppDiagnostics();

builder.Services.AddOpenApi();

// Errores uniformes { error, codigo, traceId, reintentable } para la app.
builder.Services.AddExceptionHandler<ManejadorErrores>();
builder.Services.AddProblemDetails();

// Una petición que no termina a tiempo se corta con 504 en vez de dejar a la app esperando.
var tiempoMaximoMs = builder.Configuration.GetValue("Latencia:TiempoMaximoMs", 15000);
builder.Services.AddRequestTimeouts(o => o.DefaultPolicy = new RequestTimeoutPolicy
{
    Timeout = TimeSpan.FromMilliseconds(tiempoMaximoMs),
    TimeoutStatusCode = StatusCodes.Status504GatewayTimeout
});

builder.Services.AddMemoryCache();

// Caché distribuida (idempotencia de rentas): Redis si ConnectionStrings:Redis existe; si no, memoria.
var redis = builder.Configuration.GetConnectionString("Redis");
if (!string.IsNullOrWhiteSpace(redis))
    builder.Services.AddStackExchangeRedisCache(o => { o.Configuration = redis; o.InstanceName = "lockersmart:"; });
else
    builder.Services.AddDistributedMemoryCache();

// Monitoreo: Application Insights cuando App Service define APPLICATIONINSIGHTS_CONNECTION_STRING.
if (!string.IsNullOrWhiteSpace(builder.Configuration["APPLICATIONINSIGHTS_CONNECTION_STRING"]))
    builder.Services.AddApplicationInsightsTelemetry();

// Límite por IP para login/registro/recuperación (protege contra fuerza bruta).
var limiteAuth = builder.Configuration.GetValue("Seguridad:LimiteAuthPorMinuto", 20);
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy(AuthEndpoints.PoliticaAuth, http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "sin-ip",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = limiteAuth, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.OnRejected = async (ctx, ct) =>
    {
        ctx.HttpContext.Response.Headers.RetryAfter = "60";
        await ctx.HttpContext.Response.WriteAsJsonAsync(new
        {
            error = "Demasiados intentos. Espera un minuto e inténtalo de nuevo.",
            codigo = "demasiadas_solicitudes", reintentable = true
        }, ct);
    };
});

// Detrás del balanceador de App Service: IP real del cliente (para el límite por IP).
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.KnownIPNetworks.Clear();
    o.KnownProxies.Clear();
});

// Correo (recuperación de contraseña) y notificaciones push (Expo).
builder.Services.AddSingleton<IEnviadorCorreo, SmtpEnviadorCorreo>();
builder.Services.AddHttpClient<INotificadorPush, ExpoNotificadorPush>();

// WebSocket /ws + push + difusión entre instancias (Redis): un solo punto de notificación.
builder.Services.AddSingleton<CentralTiempoReal>();
builder.Services.AddSingleton<DifusorRedis>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<DifusorRedis>());
builder.Services.AddSingleton<INotificadorTiempoReal, NotificadorIntegral>();
builder.Services.AddEndpointsApiExplorer();

// El frontend consume los estados como texto, no como valores numéricos.
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));

// Controles de arranque: ausentes => false (no ejecutar procesos automáticos).
var databaseInitializerEnabled = builder.Configuration.GetValue<bool>("DatabaseInitializer:Enabled");
var rentaExpirationEnabled = builder.Configuration.GetValue<bool>("Workers:RentaExpiration:Enabled");
var commandExpirationEnabled = builder.Configuration.GetValue<bool>("Workers:CommandExpiration:Enabled");
var serviceBusEventsEnabled = builder.Configuration.GetValue<bool>("Workers:ServiceBusEvents:Enabled");

// Proveedor: FaceRecognition:Proveedor = "CustomVision" | "AzureFace". Si no se indica, se usa
// Custom Vision cuando hay CustomVision:PredictionKey y Azure Face en caso contrario.
var proveedorFacial = builder.Configuration["FaceRecognition:Proveedor"] is { Length: > 0 } pf
    ? pf
    : string.IsNullOrWhiteSpace(builder.Configuration["CustomVision:PredictionKey"]) ? "AzureFace" : "CustomVision";

// Lista por NOMBRE (nunca valores) las claves que faltan. Si falta una obligatoria, no arranca.
var enAzure = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WEBSITE_SITE_NAME"));
var revisionConfig = VerificadorConfiguracion.Revisar(builder.Configuration, proveedorFacial);
if (revisionConfig.Obligatorias.Count > 0)
    throw new InvalidOperationException(
        "Faltan claves obligatorias de configuración -> " +
        VerificadorConfiguracion.Describir(revisionConfig.Obligatorias) + ". " +
        VerificadorConfiguracion.Ayuda(enAzure));

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Falta ConnectionStrings:DefaultConnection.");

builder.Services.AddDbContext<AppDbContext>(options =>
{
    options.UseSqlServer(connectionString);
});

builder.Services.AddScoped<IAuthService, AuthService>();
builder.Services.AddScoped<ILockerService, LockerService>();
builder.Services.AddScoped<IRentaService, RentaService>();
builder.Services.AddScoped<IBlobStorageService, AzureBlobStorageService>();

// El servicio facial solo se registra si está habilitado: así la API puede
// arrancar sin credenciales cuando está temporalmente desactivado.
// Proveedor elegido arriba (proveedorFacial). Sin sus claves no se registra: así el login con
// contraseña sigue funcionando mientras agregas las claves de Custom Vision.
var facialListo = VerificadorConfiguracion.ProveedorFacialListo(builder.Configuration, proveedorFacial);
if (builder.Configuration.GetValue<bool>("FaceRecognition:Enabled") && facialListo)
{
    if (proveedorFacial.Equals("CustomVision", StringComparison.OrdinalIgnoreCase))
        builder.Services.AddHttpClient<IFaceRecognitionService, CustomVisionFaceRecognitionService>(
            c => c.Timeout = TimeSpan.FromSeconds(10));
    else
        builder.Services.AddHttpClient<IFaceRecognitionService, AzureFaceRecognitionService>();
}
builder.Services.AddSingleton<IDeviceMessagingService, AzureServiceBusMessagingService>();

if (rentaExpirationEnabled)
    builder.Services.AddHostedService<RentaExpirationWorker>();

if (commandExpirationEnabled)
    builder.Services.AddHostedService<CommandExpirationWorker>();

// El worker de eventos valida AzureServiceBus:ConnectionString en su ExecuteAsync.
if (serviceBusEventsEnabled)
    builder.Services.AddHostedService<AzureServiceBusEventsWorker>();

if (builder.Configuration.GetValue("Workers:MonitorLatidos:Enabled", true))
    builder.Services.AddHostedService<MonitorLatidosWorker>();

var jwtKey = builder.Configuration["Jwt:Key"]
    ?? throw new InvalidOperationException("Falta Jwt:Key.");
var jwtIssuer = builder.Configuration["Jwt:Issuer"];
var jwtAudience = builder.Configuration["Jwt:Audience"];

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwtIssuer,
            ValidAudience = jwtAudience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtKey)),
            ClockSkew = TimeSpan.FromSeconds(30)
        };
    });

builder.Services.AddAuthorization();

var corsOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins")
    .Get<string[]>()?
    .Select(origin => origin?.Trim() ?? string.Empty)
    .Where(origin => !string.IsNullOrWhiteSpace(origin))
    .Distinct(StringComparer.OrdinalIgnoreCase)
    .ToArray() ?? [];

if (corsOrigins.Any(origin => origin == "*"))
    throw new InvalidOperationException("Cors:AllowedOrigins no admite el valor '*'.");

if (corsOrigins.Length > 0)
{
    builder.Services.AddCors(options =>
    {
        options.AddPolicy(CorsPolicyName, policy => policy
            .WithOrigins(corsOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod()
            .WithExposedHeaders("Server-Timing", "X-Tiempo-Respuesta-Ms", "Retry-After", "X-Total-Count")
            .AllowCredentials());
    });
}

var app = builder.Build();

app.Logger.LogInformation(
    "Configuración de arranque. Entorno={Entorno} FaceEnabled={FaceEnabled} ProveedorFacial={Proveedor} " +
    "CustomVisionConfigurado={CustomVision} FacialActivo={FacialActivo} " +
    "FaceEndpointConfigurado={FaceEndpointConfigurado} FaceKeyConfigurada={FaceKeyConfigurada} " +
    "BlobConfigurado={BlobConfigurado}",
    app.Environment.EnvironmentName,
    app.Configuration.GetValue<bool>("FaceRecognition:Enabled"),
    proveedorFacial,
    !string.IsNullOrWhiteSpace(app.Configuration["CustomVision:PredictionKey"]),
    app.Configuration.GetValue<bool>("FaceRecognition:Enabled") && facialListo,
    !string.IsNullOrWhiteSpace(app.Configuration["AzureFace:Endpoint"]),
    !string.IsNullOrWhiteSpace(app.Configuration["AzureFace:Key"]),
    !string.IsNullOrWhiteSpace(app.Configuration["AzureBlobStorage:ConnectionString"]));

if (revisionConfig.Opcionales.Count > 0)
    app.Logger.LogWarning(
        "Claves sin configurar (la API arranca, pero estas funciones no estarán disponibles) -> {Faltantes}. {Ayuda}",
        VerificadorConfiguracion.Describir(revisionConfig.Opcionales), VerificadorConfiguracion.Ayuda(enAzure));
else
    app.Logger.LogInformation("Configuración completa: no falta ninguna clave.");

app.UseForwardedHeaders();
app.UseExceptionHandler();
app.UseMiddleware<MedidorLatencia>();

if (app.Environment.IsDevelopment())
    app.MapOpenApi();
else
    app.UseHttpsRedirection();

if (corsOrigins.Length > 0)
    app.UseCors(CorsPolicyName);

app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(15) });

app.UseAuthentication();
app.UseAuthorization();
app.UseRequestTimeouts();
app.UseRateLimiter();

app.MapAuthEndpoints();
app.MapLockerEndpoints();
app.MapRentaEndpoints();
app.MapDeviceEndpoints();
app.MapDeviceCaptureEndpoints();
app.MapSaludEndpoints();
app.MapActividadEndpoints();

// La autenticación del WebSocket va en su primer mensaje (ver CentralTiempoReal).
app.Map("/ws", (HttpContext http, CentralTiempoReal central) => central.AtenderAsync(http))
    .AllowAnonymous()
    .DisableRequestTimeout();

if (app.Configuration.GetValue<bool>("DatabaseInitializer:AplicarMigraciones"))
    await DatabaseInitializer.AplicarMigracionesAsync(app.Services);

if (databaseInitializerEnabled)
    await DatabaseInitializer.InitializeAsync(app.Services, app.Configuration);

app.Run();
