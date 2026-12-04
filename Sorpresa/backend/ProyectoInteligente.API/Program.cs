using System.Text;
using System.Text.Json.Serialization;
using LockerSmart.API.Endpoints;
using LockerSmart.Application.Interfaces;
using LockerSmart.Infrastructure.Data;
using LockerSmart.Infrastructure.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;

const string CorsPolicyName = "Default";

var builder = WebApplication.CreateBuilder(args);

// En Azure App Service, escribe los ILogger en los archivos que lee el Log Stream.
// En local no se activa para no generar archivos fuera del proyecto.
if (!string.IsNullOrEmpty(Environment.GetEnvironmentVariable("WEBSITE_SITE_NAME")))
    builder.Logging.AddAzureWebAppDiagnostics();

builder.Services.AddOpenApi();
builder.Services.AddEndpointsApiExplorer();

// El frontend consume los estados como texto, no como valores numéricos.
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));

// Controles de arranque: ausentes => false (no ejecutar procesos automáticos).
var databaseInitializerEnabled = builder.Configuration.GetValue<bool>("DatabaseInitializer:Enabled");
var rentaExpirationEnabled = builder.Configuration.GetValue<bool>("Workers:RentaExpiration:Enabled");
var commandExpirationEnabled = builder.Configuration.GetValue<bool>("Workers:CommandExpiration:Enabled");
var serviceBusEventsEnabled = builder.Configuration.GetValue<bool>("Workers:ServiceBusEvents:Enabled");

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
// arrancar sin credenciales de Azure Face cuando está temporalmente desactivado.
if (builder.Configuration.GetValue<bool>("FaceRecognition:Enabled"))
    builder.Services.AddHttpClient<IFaceRecognitionService, AzureFaceRecognitionService>();
builder.Services.AddSingleton<IDeviceMessagingService, AzureServiceBusMessagingService>();

if (rentaExpirationEnabled)
    builder.Services.AddHostedService<RentaExpirationWorker>();

if (commandExpirationEnabled)
    builder.Services.AddHostedService<CommandExpirationWorker>();

// El worker de eventos valida AzureServiceBus:ConnectionString en su ExecuteAsync.
if (serviceBusEventsEnabled)
    builder.Services.AddHostedService<AzureServiceBusEventsWorker>();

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
            .AllowCredentials());
    });
}

var app = builder.Build();

app.Logger.LogInformation(
    "Configuración de arranque. Entorno={Entorno} FaceEnabled={FaceEnabled} " +
    "FaceEndpointConfigurado={FaceEndpointConfigurado} FaceKeyConfigurada={FaceKeyConfigurada} " +
    "BlobConfigurado={BlobConfigurado}",
    app.Environment.EnvironmentName,
    app.Configuration.GetValue<bool>("FaceRecognition:Enabled"),
    !string.IsNullOrWhiteSpace(app.Configuration["AzureFace:Endpoint"]),
    !string.IsNullOrWhiteSpace(app.Configuration["AzureFace:Key"]),
    !string.IsNullOrWhiteSpace(app.Configuration["AzureBlobStorage:ConnectionString"]));

if (app.Environment.IsDevelopment())
    app.MapOpenApi();
else
    app.UseHttpsRedirection();

if (corsOrigins.Length > 0)
    app.UseCors(CorsPolicyName);

app.UseAuthentication();
app.UseAuthorization();

app.MapAuthEndpoints();
app.MapLockerEndpoints();
app.MapRentaEndpoints();
app.MapDeviceEndpoints();

if (databaseInitializerEnabled)
    await DatabaseInitializer.InitializeAsync(app.Services, app.Configuration);

app.Run();
