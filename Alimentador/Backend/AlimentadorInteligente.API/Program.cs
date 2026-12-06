using Microsoft.AspNetCore.RateLimiting;
using System.Text;
using AlimentadorInteligente.Application;
using AlimentadorInteligente.API;
using System.Text.Json;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi;
using AlimentadorInteligente.API.Middleware;
using AlimentadorInteligente.Infrastructure;
using AlimentadorInteligente.Infrastructure.Security;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddHttpClient<IAzureServices, AzureServices>(http => http.Timeout = TimeSpan.FromSeconds(30));
builder.Services.AddScoped<RecognitionProcessor>();
builder.Logging.AddFilter("System.Net.Http.HttpClient", LogLevel.None);
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = 429;
    // Las lecturas de la app no comparten el límite de las consultas de IA.
    options.AddConcurrencyLimiter("recognition", o => { o.PermitLimit = 2; o.QueueLimit = 0; });
});

// Capas: Application (servicios) + Infrastructure (Azure SQL, JWT, hash)
builder.Services.AddApplication();
builder.Services.AddInfrastructure(builder.Configuration);

// El front espera JSON en snake_case (amount_g, daily_goal_g, birth_date...)
builder.Services.AddControllers().AddJsonOptions(o =>
{
    o.JsonSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower;
});

// Autenticación JWT
var jwt = builder.Configuration.GetSection("Jwt").Get<JwtOptions>()
          ?? throw new InvalidOperationException("Falta la sección Jwt en la configuración.");
if (string.IsNullOrWhiteSpace(jwt.Key) || jwt.Key.Length < 32 || jwt.Key.Contains("CAMBIA-"))
    throw new InvalidOperationException("Jwt:Key debe tener al menos 32 caracteres.");

builder.Services
    .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(o =>
    {
        o.MapInboundClaims = false; // para leer el claim "sub" tal cual
        o.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidIssuer = jwt.Issuer,
            ValidateAudience = true,
            ValidAudience = jwt.Audience,
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Key)),
            ClockSkew = TimeSpan.FromMinutes(1),
        };
    });
builder.Services.AddAuthorization();

// Expo web en cualquier laptop, con sesión JWT y solo estos orígenes locales.
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>()
    ?? ["http://localhost:8081", "http://127.0.0.1:8081"];
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
{
    if (origins.Length > 0) p.WithOrigins(origins).AllowAnyHeader().AllowAnyMethod();
}));

// OpenAPI nativo de .NET 10 (como en el template) + esquema Bearer para probar con Swagger UI
builder.Services.AddOpenApi(o => o.AddDocumentTransformer((doc, _, _) =>
{
    doc.Info = new OpenApiInfo { Title = "Alimentador Inteligente API", Version = "v1" };
    doc.Components ??= new OpenApiComponents();
    doc.Components.SecuritySchemes ??= new Dictionary<string, IOpenApiSecurityScheme>();
    doc.Components.SecuritySchemes["Bearer"] = new OpenApiSecurityScheme
    {
        Type = SecuritySchemeType.Http,
        Scheme = "bearer",
        BearerFormat = "JWT",
        Description = "Pega aquí el token que regresa /api/auth/login",
    };
    doc.Security ??= [];
    doc.Security.Add(new OpenApiSecurityRequirement
    {
        [new OpenApiSecuritySchemeReference("Bearer", doc)] = [],
    });
    return Task.CompletedTask;
}));

var app = builder.Build();

app.UseMiddleware<ErrorHandlingMiddleware>();
app.MapOpenApi();
app.UseSwaggerUI(o => o.SwaggerEndpoint("/openapi/v1.json", "Alimentador Inteligente API v1"));
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseCors();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

app.MapGet("/health", () => Results.Ok(new { status = "up" }));
app.MapGet("/api/health", () => Results.Ok(new { ok = true }));
app.MapControllers();
app.MapMethods("/api/{**path}", ["GET", "POST", "PUT", "DELETE", "PATCH"],
    () => Results.NotFound(new { error = "Ruta de API no encontrada." }));
app.MapFallbackToFile("index.html");

app.Run();

public partial class Program { }
