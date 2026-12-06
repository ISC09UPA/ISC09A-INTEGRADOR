using InvernaderoInteligente.Application.Seguridad;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.API.Middleware;
using InvernaderoInteligente.API.Salud;
using InvernaderoInteligente.API.Seguridad;
using InvernaderoInteligente.Infrastructure.Configuracion;
using Microsoft.AspNetCore.Diagnostics.HealthChecks;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Services;
using InvernaderoInteligente.Infrastructure.Services.Prediccion;
using InvernaderoInteligente.Infrastructure;
using InvernaderoInteligente.Infrastructure.Data;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.IdentityModel.Tokens;

var builder = WebApplication.CreateBuilder(args);

// Swagger/OpenAPI: solo en desarrollo (ver más abajo, app.Environment.IsDevelopment()).
var connectionString = builder.Configuration.GetConnectionString("Invernadero");
var corsOrigins = (builder.Configuration["Cors:AllowedOrigins"] ?? string.Empty)
    .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
var usarSqlServer = string.Equals(
    builder.Configuration["Database:Provider"],
    "SqlServer",
    StringComparison.OrdinalIgnoreCase);

// Revisión única de la configuración (lista completa en Infrastructure/Configuracion/RevisionConfiguracion.cs).
// En producción no se arranca si falta algo obligatorio; los servicios opcionales solo se reportan.
var configuracion = new ResumenConfiguracion(RevisionConfiguracion.Revisar(clave => builder.Configuration[clave]));
var faltantesObligatorios = configuracion.Servicios
    .Where(s => s.Importancia == Importancia.Obligatoria && !s.Configurado)
    .SelectMany(s => s.Faltantes)
    .ToList();

if (!builder.Environment.IsDevelopment() && faltantesObligatorios.Count > 0)
    throw new InvalidOperationException(
        $"Falta configuración obligatoria en App Service: {string.Join(", ", faltantesObligatorios)}.");

builder.Services.AddSingleton(configuracion);
builder.Services.AddHealthChecks()
    .AddCheck<ConfiguracionHealthCheck>("configuracion")
    .AddCheck<BaseDatosHealthCheck>("baseDatos")
    .AddCheck<TelemetriaHealthCheck>("telemetria");

// Cuerpo máximo por defecto 1 MB (JSON); voz (15 MB), diagnóstico (4 MB) y foto de la Pi (2 MB) lo suben con [RequestSizeLimit]
builder.WebHost.ConfigureKestrel(o =>
{
    o.Limits.MaxRequestBodySize = LimitesPeticion.CuerpoMaximoBytes;
    o.AddServerHeader = false; // no anunciar "Server: Kestrel"
});
builder.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(o =>
    o.MultipartBodyLengthLimit = LimitesPeticion.CuerpoMaximoBytes);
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

// Predicción: endpoint de Azure ML si hay AzureMl__ScoringUri y AzureMl__Key (opcionales); si no, o si el endpoint
// falla, el mismo modelo en ONNX dentro de la API (ModeloPrediccion/, generado por Invernadero/ML/exportar_onnx.py).
builder.Services.AddSingleton(builder.Configuration.GetSection("AzureMl").Get<AzureMlOpciones>()
    ?? new AzureMlOpciones());
builder.Services.AddSingleton(sp => new ModeloPrediccionLocal(
    sp.GetRequiredService<ILogger<ModeloPrediccionLocal>>(),
    builder.Configuration["Prediccion:CarpetaModelo"]));
builder.Services.AddHttpClient<IPrediccionService, PrediccionService>(c => c.Timeout = TimeSpan.FromSeconds(30));

// Comandos a la Raspberry por IoT Hub (métodos directos): app setting IoTHub__Key
// (llave de la directiva "service"); HostName y DeviceId ya tienen el valor del contrato.
builder.Services.AddSingleton(builder.Configuration.GetSection("IoTHub").Get<IoTHubOpciones>()
    ?? new IoTHubOpciones());
builder.Services.AddHttpClient<IoTHubComandos>(c => c.Timeout = TimeSpan.FromSeconds(30));
// "estado" se comparte unos segundos entre teléfonos (IoTHub__SegundosCacheEstado) para no gastar la cuota del hub
builder.Services.AddSingleton<CacheEstadoDispositivo>();
builder.Services.AddTransient<IComandosDispositivo>(sp => new ComandosConCache(
    sp.GetRequiredService<IoTHubComandos>(),
    sp.GetRequiredService<CacheEstadoDispositivo>()));
// Permisos por comando, paro de emergencia, límite de riegos manuales (Comandos__MaxRiegosManualesPorHora) y bitácora
builder.Services.AddSingleton(builder.Configuration.GetSection("Comandos").Get<ComandosOpciones>() ?? new ComandosOpciones());
// App setting Riego__MaxManualesPorDia (2): riegos manuales por día de México, todos los roles, botón y voz
builder.Services.AddSingleton(builder.Configuration.GetSection("Riego").Get<RiegoOpciones>() ?? new RiegoOpciones());
builder.Services.AddScoped<SugerenciaRiego>();
builder.Services.AddScoped<EjecutorComandos>();

// Azure Speech (comandos por voz): app settings AzureSpeech__Key y AzureSpeech__Region.
builder.Services.AddSingleton(builder.Configuration.GetSection("AzureSpeech").Get<AzureSpeechOpciones>()
    ?? new AzureSpeechOpciones());
builder.Services.AddHttpClient<ITranscriptorVoz, AzureSpeechTranscriptor>(c => c.Timeout = TimeSpan.FromSeconds(60));

// Azure Maps (viveros cercanos y teselas del mapa): app setting AzureMaps__Key.
builder.Services.AddMemoryCache();
builder.Services.AddSingleton(builder.Configuration.GetSection("AzureMaps").Get<AzureMapsOpciones>()
    ?? new AzureMapsOpciones());
builder.Services.AddHttpClient<IViverosService, AzureMapsViveros>(c => c.Timeout = TimeSpan.FromSeconds(20));

// Fotos (cámara de la Raspberry y teléfono): Azure Blob Storage, contenedor privado, con la identidad administrada
// de la API (sin llaves). App settings Fotos__BlobUrl, Fotos__Contenedor (fotos) y Fotos__DiasRetencion (30).
// En desarrollo sin Fotos__BlobUrl se guardan en una carpeta local (Fotos__CarpetaLocal).
var fotos = builder.Configuration.GetSection("Fotos").Get<FotosOpciones>() ?? new FotosOpciones();
builder.Services.AddSingleton(fotos);
if (fotos.BlobConfigurado)
    builder.Services.AddSingleton<IAlmacenFotos, BlobAlmacenFotos>();
else if (builder.Environment.IsDevelopment())
    builder.Services.AddSingleton<IAlmacenFotos>(new CarpetaAlmacenFotos(
        fotos.CarpetaLocal ?? Path.Combine(builder.Environment.ContentRootPath, "fotos-locales")));
else
    builder.Services.AddSingleton<IAlmacenFotos, SinAlmacenFotos>();
builder.Services.AddHostedService<LimpiezaFotosWorker>();

// Una lectura de más de Lecturas__MinutosVigencia (5) no se muestra como actual ni se usa en el diagnóstico
builder.Services.AddSingleton(builder.Configuration.GetSection("Lecturas").Get<LecturasOpciones>() ?? new LecturasOpciones());
builder.Services.AddInfrastructure(
    connectionString ?? "Data Source=invernadero.db",
    usarSqlServer);

// Alertas: reglas al guardar lecturas/riegos, push (Expo) y correo (Azure Communication Services).
// App settings AcsEmail__ConnectionString y AcsEmail__Remitente (o AcsEmail__Dominio para un dominio propio);
// opcionales AcsEmail__UsuarioRemitente, AcsEmail__Destinatarios (correos extra) y Alertas__*.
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
var llaveJwtFaltante = string.IsNullOrWhiteSpace(auth.JwtKey) ||
    Encoding.UTF8.GetByteCount(auth.JwtKey) < RevisionConfiguracion.BytesMinimosJwt;
// Solo en desarrollo llega hasta aquí sin llave válida (en producción ya se detuvo arriba):
// se usa una temporal y las sesiones se pierden al reiniciar.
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
        // Usuario borrado, desactivado, con otro rol o con otra contraseña: el token deja de servir (401)
        o.Events = new JwtBearerEvents
        {
            OnTokenValidated = async contexto =>
            {
                var validador = contexto.HttpContext.RequestServices.GetRequiredService<ValidadorSesion>();
                if (await validador.MotivoInvalidaAsync(contexto.Principal!, contexto.HttpContext.RequestAborted) is { } motivo)
                    contexto.Fail(motivo);
            }
        };
    })
    // Token corto de las teselas del mapa (Seguridad/TokenTeselas.cs): otra llave y otra audiencia
    .AddJwtBearer(TokenTeselas.Esquema, o =>
    {
        o.MapInboundClaims = false;
        o.TokenValidationParameters = TokenTeselas.Validacion(auth.Llave);
    });
builder.Services.AddSingleton<TokenTeselas>();
builder.Services.AddSingleton<ValidadorSesion>();
builder.Services.AddSingleton<ICacheSesiones>(sp => sp.GetRequiredService<ValidadorSesion>());
// Roles visitante / operador / admin: matriz de permisos en Seguridad/Politicas.cs
builder.Services.AgregarPoliticas();

// Límites: login/registro por IP (RateLimit__AuthPorMinuto, 10); lo que gasta cuota de Azure por usuario y
// endpoint (RateLimit__AzurePorMinuto, 20: diagnósticos, voz, predicción y viveros); teselas del mapa
// (RateLimit__TeselasPorMinuto, 300)
builder.Services.AgregarLimiteAuth(
    builder.Configuration.GetValue("RateLimit:AuthPorMinuto", 10),
    builder.Configuration.GetValue("RateLimit:AzurePorMinuto", 20),
    builder.Configuration.GetValue("RateLimit:TeselasPorMinuto", 300));

var app = builder.Build();

app.UseExceptionHandler();
app.UseMiddleware<CabecerasSeguridad>();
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

    // Resumen en el log de arranque: qué funciona y qué variables faltan (nunca los valores)
    foreach (var servicio in configuracion.Servicios)
    {
        if (servicio.Configurado)
            app.Logger.LogInformation("Configuración OK: {Servicio}", servicio.Servicio);
        else
            app.Logger.LogWarning("Configuración incompleta: {Servicio} ({Para}). Falta: {Faltantes}",
                servicio.Servicio, servicio.Para, string.Join(", ", servicio.Faltantes));
    }

    if (llaveJwtFaltante)
        app.Logger.LogWarning("Desarrollo sin Auth__JwtKey: se usa una llave temporal y las sesiones se pierden al reiniciar.");

    // Nunca se escribe la contraseña: solo si es débil (menos de 12 caracteres o de las 1000 más usadas)
    if (!string.IsNullOrWhiteSpace(auth.AdminPassword) && ContrasenasComunes.EsDebilParaAdmin(auth.AdminPassword))
        app.Logger.LogWarning("Auth__AdminPassword es débil (menos de 12 caracteres o muy común): cámbiala en App Service.");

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
    app.MapOpenApi().AllowAnonymous(); // solo en desarrollo
    app.UseSwaggerUI(o => o.SwaggerEndpoint("/openapi/v1.json", "Invernadero API v1"));
}

// Salud: /salud es público y solo dice ok / degradado / error (sirve para el "Health check" de App Service).
// /api/Salud da el detalle por servicio y qué variables faltan: solo admin.
app.MapHealthChecks("/salud").AllowAnonymous();
app.MapHealthChecks("/api/Salud", new HealthCheckOptions { ResponseWriter = RespuestaSalud.EscribirAsync })
    .RequireAuthorization(Politicas.Admin);

app.MapControllers();
app.Run();

/// <summary>Límites de tamaño de las peticiones.</summary>
public static class LimitesPeticion
{
    public const long CuerpoMaximoBytes = 1024 * 1024;
}
