using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.API.Middleware;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Services;
using InvernaderoInteligente.Infrastructure;
using InvernaderoInteligente.Infrastructure.Data;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);
var apiKey = builder.Configuration["TelemetriaApi:ApiKey"];
var connectionString = builder.Configuration.GetConnectionString("Invernadero");
var corsOrigins = (builder.Configuration["Cors:AllowedOrigins"] ?? string.Empty)
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
var usarSqlServer = string.Equals(
    builder.Configuration["Database:Provider"],
    "SqlServer",
    StringComparison.OrdinalIgnoreCase);

if (!builder.Environment.IsDevelopment() && string.IsNullOrWhiteSpace(apiKey))
    throw new InvalidOperationException("Falta la configuración TelemetriaApi__ApiKey para proteger la API en producción.");

if (string.IsNullOrWhiteSpace(connectionString) && !builder.Environment.IsDevelopment())
    throw new InvalidOperationException("Falta ConnectionStrings__Invernadero. Configura Azure SQL antes de iniciar la API en producción.");

if (!builder.Environment.IsDevelopment() && !usarSqlServer)
    throw new InvalidOperationException("Falta Database__Provider=SqlServer. Configura el proveedor de Azure SQL en producción.");

builder.Services.AddControllers();
builder.Services.AddOpenApi();
builder.Services.AddCors(options =>
{
    options.AddPolicy("MobileWeb", policy =>
    {
        if (corsOrigins.Length > 0)
            policy.WithOrigins(corsOrigins).AllowAnyHeader().AllowAnyMethod();
    });
});

// Errores con formato estándar (ProblemDetails): 409 para duplicados, 500 para lo demás
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ManejadorErrores>();

// Custom Vision (SCRUM-49): app settings CustomVision__PredictionEndpoint, CustomVision__PredictionKey,
// CustomVision__Especies__ProjectId/PublishedName y CustomVision__Estado__ProjectId/PublishedName.
var customVision = builder.Configuration.GetSection("CustomVision").Get<CustomVisionOpciones>()
    ?? new CustomVisionOpciones();
builder.Services.AddSingleton(customVision);
builder.Services.AddHttpClient<IClasificadorImagenes, CustomVisionClasificador>(c => c.Timeout = TimeSpan.FromSeconds(30));

// Azure ML (endpoint invernadero-prediccion): app settings AzureMl__ScoringUri y AzureMl__Key.
builder.Services.AddSingleton(builder.Configuration.GetSection("AzureMl").Get<AzureMlOpciones>()
    ?? new AzureMlOpciones());
builder.Services.AddHttpClient<IPrediccionService, AzureMlPrediccionService>(c => c.Timeout = TimeSpan.FromSeconds(60));

// Comandos a la Raspberry por IoT Hub (métodos directos): app setting IoTHub__Key
// (llave de la directiva "service"); HostName y DeviceId ya tienen el valor del contrato.
builder.Services.AddSingleton(builder.Configuration.GetSection("IoTHub").Get<IoTHubOpciones>()
    ?? new IoTHubOpciones());
builder.Services.AddHttpClient<IComandosDispositivo, IoTHubComandos>(c => c.Timeout = TimeSpan.FromSeconds(30));

// Azure Speech (comandos por voz): app settings AzureSpeech__Key y AzureSpeech__Region.
builder.Services.AddSingleton(builder.Configuration.GetSection("AzureSpeech").Get<AzureSpeechOpciones>()
    ?? new AzureSpeechOpciones());
builder.Services.AddHttpClient<ITranscriptorVoz, AzureSpeechTranscriptor>(c => c.Timeout = TimeSpan.FromSeconds(60));

// Azure Maps (viveros cercanos y teselas del mapa): app setting AzureMaps__Key.
builder.Services.AddMemoryCache();
builder.Services.AddSingleton(builder.Configuration.GetSection("AzureMaps").Get<AzureMapsOpciones>()
    ?? new AzureMapsOpciones());
builder.Services.AddHttpClient<IViverosService, AzureMapsViveros>(c => c.Timeout = TimeSpan.FromSeconds(20));

builder.Services.AddInfrastructure(
    connectionString ?? "Data Source=invernadero.db",
    usarSqlServer);

// Alertas: reglas al guardar lecturas/riegos, push (Expo) y correo (Azure Communication Services).
// App settings AcsEmail__ConnectionString y AcsEmail__Remitente; opcionales AcsEmail__Destinatarios (correos extra) y Alertas__*.
// El correo llega a los usuarios activos con RecibirAlertas = true.
builder.Services.AddSingleton(builder.Configuration.GetSection("Alertas").Get<AlertaOpciones>() ?? new AlertaOpciones());
var acsEmail = builder.Configuration.GetSection("AcsEmail").Get<AcsEmailOpciones>() ?? new AcsEmailOpciones();
builder.Services.AddSingleton(acsEmail);
builder.Services.AddSingleton<AcsCorreoNotificador>();
builder.Services.AddSingleton<INotificadorCorreo>(sp => sp.GetRequiredService<AcsCorreoNotificador>());
// Código de verificación del registro: por ACS; en desarrollo local sin ACS se escribe en el log
if (builder.Environment.IsDevelopment() && !new AcsCorreoNotificador(acsEmail).Configurado)
    builder.Services.AddSingleton<INotificadorCodigoVerificacion, CodigoEnLogNotificador>();
else
    builder.Services.AddSingleton<INotificadorCodigoVerificacion>(sp => sp.GetRequiredService<AcsCorreoNotificador>());
// Borra las cuentas que no verificaron su correo en 24 h (al arrancar y cada hora)
builder.Services.AddHostedService<LimpiezaCuentasSinVerificarWorker>();
builder.Services.AddSingleton(builder.Configuration.GetSection("ExpoPush").Get<ExpoPushOpciones>() ?? new ExpoPushOpciones());
builder.Services.AddHttpClient<INotificadorPush, ExpoPushNotificador>(c => c.Timeout = TimeSpan.FromSeconds(20));
builder.Services.AddSingleton<ColaAlertas>();
builder.Services.AddHostedService<EnvioAlertasWorker>();
builder.Services.AddHostedService<RevisionSinDatosWorker>();

// Usuarios y JWT (Bloque 7): app settings Auth__JwtKey y Auth__AdminPassword.
var auth = builder.Configuration.GetSection("Auth").Get<AuthOpciones>() ?? new AuthOpciones();
var llaveJwtFaltante = string.IsNullOrWhiteSpace(auth.JwtKey) || Encoding.UTF8.GetByteCount(auth.JwtKey) < 32;
// Sin llave válida se usa una temporal: la API sigue funcionando, pero las sesiones se pierden al reiniciar
auth.Llave = llaveJwtFaltante ? RandomNumberGenerator.GetBytes(32) : Encoding.UTF8.GetBytes(auth.JwtKey!);
builder.Services.AddSingleton(auth);
builder.Services.AddSingleton<IGeneradorToken, GeneradorTokenJwt>();
builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false;
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidIssuer = AuthOpciones.Emisor,
            ValidAudience = AuthOpciones.Audiencia,
            IssuerSigningKey = new SymmetricSecurityKey(auth.Llave),
            NameClaimType = "name",
            RoleClaimType = "role",
            ClockSkew = TimeSpan.FromMinutes(2)
        };
    });
builder.Services.AddAuthorization();

// Límite de intentos en /api/Auth/login y /api/Auth/registro (por IP): RateLimit__AuthPorMinuto (10 por defecto)
builder.Services.AgregarLimiteAuth(builder.Configuration.GetValue("RateLimit:AuthPorMinuto", 10));

var app = builder.Build();

app.UseExceptionHandler();
app.UseCors("MobileWeb");
app.UseMiddleware<ApiKeyMiddleware>();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

// SQLite local usa EnsureCreated (si tu invernadero.db es viejo, bórralo para que se cree Diagnosticos).
// En Azure SQL se crean al arrancar las tablas nuevas que falten (idempotente, ver EsquemaSqlServer).
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
    if (app.Environment.IsDevelopment() && !usarSqlServer)
        db.Database.EnsureCreated();
    else if (usarSqlServer)
        await EsquemaSqlServer.AsegurarAsync(db, app.Logger);

    if (llaveJwtFaltante)
        app.Logger.LogError("Falta Auth__JwtKey (≥ 32 bytes): se usa una llave temporal y las sesiones se pierden al reiniciar.");

    // Admin inicial (solo si no existe una cuenta con ese correo)
    if (!string.IsNullOrWhiteSpace(auth.AdminPassword))
    {
        try
        {
            await scope.ServiceProvider.GetRequiredService<IUsuarioService>()
                .AsegurarAdminAsync(auth.AdminEmail, auth.AdminNombre, auth.AdminPassword);
        }
        catch (Exception ex)
        {
            app.Logger.LogError(ex, "No se pudo crear el admin inicial");
        }
    }
    else
    {
        app.Logger.LogWarning("Falta Auth__AdminPassword: no se crea el admin inicial.");
    }
}

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwaggerUI(o => o.SwaggerEndpoint("/openapi/v1.json", "Invernadero API v1"));
}

app.MapControllers();
app.Run();
