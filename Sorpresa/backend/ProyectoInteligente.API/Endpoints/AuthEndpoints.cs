using System.Security.Claims;
using System.Text.Json;
using LockerSmart.Application.DTOs;
using LockerSmart.Application.Interfaces;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Caching.Memory;

namespace LockerSmart.API.Endpoints;

public sealed class FaceLoginForm
{
    [FromForm] public IFormFile? Foto { get; set; }
}

public sealed record RecuperarRequest(string? Email);
public sealed record RestablecerRequest(string? Email, string? Codigo, string? NuevaPassword);
public sealed record PushTokenRequest(string? Token);
public sealed record EtiquetaFacialRequest(string? Etiqueta);

public static class AuthEndpoints
{
    /// <summary>Política de límite de solicitudes por IP para login, registro y recuperación.</summary>
    public const string PoliticaAuth = "auth";
    private const int MaxFallosLogin = 5;

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public static void MapAuthEndpoints(this WebApplication app)
    {
        var group = app.MapGroup("/api/auth");

        // Acepta JSON (sin foto) y multipart/form-data (con foto opcional).
        group.MapPost("/registro", async (
            HttpRequest request,
            IAuthService service,
            CancellationToken ct) =>
        {
            string nombre;
            string email;
            string password;
            byte[]? foto = null;
            string? contentType = null;

            if (request.HasFormContentType)
            {
                var form = await request.ReadFormAsync(ct);
                nombre = form["Nombre"].ToString();
                email = form["Email"].ToString();
                password = form["Password"].ToString();

                var archivo = form.Files.GetFile("Foto");
                if (archivo is { Length: > 0 })
                {
                    await using var memory = new MemoryStream();
                    await archivo.CopyToAsync(memory, ct);
                    foto = memory.ToArray();
                    contentType = archivo.ContentType;
                }
            }
            else
            {
                RegistroRequest? datos;
                try
                {
                    datos = await JsonSerializer.DeserializeAsync<RegistroRequest>(
                        request.Body, JsonOptions, ct);
                }
                catch (JsonException)
                {
                    return Results.BadRequest(new { error = "El cuerpo JSON no es válido." });
                }

                if (datos is null)
                    return Results.BadRequest(new { error = "Faltan datos de registro." });

                nombre = datos.Nombre ?? "";
                email = datos.Email ?? "";
                password = datos.Password ?? "";
            }

            var (response, error) = await service.RegistrarAsync(
                new RegistroRequest(nombre, email, password), foto, contentType, ct);

            return response is null
                ? Results.BadRequest(new { error })
                : Results.Ok(response);
        })
        .DisableAntiforgery()
        .RequireRateLimiting(PoliticaAuth);

        // Bloqueo por cuenta: 5 contraseñas incorrectas en 15 min bloquean ese correo 15 min
        // (además del límite por IP de la política "auth").
        group.MapPost("/login", async (LoginRequest request, IAuthService service, IMemoryCache cache, CancellationToken ct) =>
        {
            var clave = "login-fallos:" + (request.Email ?? "").Trim().ToLowerInvariant();
            if (cache.TryGetValue(clave, out int fallos) && fallos >= MaxFallosLogin)
                return Results.Json(new
                {
                    error = "Demasiados intentos fallidos. Espera 15 minutos o restablece tu contraseña.",
                    codigo = "cuenta_bloqueada_temporalmente"
                }, statusCode: StatusCodes.Status429TooManyRequests);

            if (await service.LoginAsync(request, ct) is { } response)
            {
                cache.Remove(clave);
                return Results.Ok(response);
            }
            cache.Set(clave, fallos + 1, TimeSpan.FromMinutes(15));
            return Results.Unauthorized();
        }).RequireRateLimiting(PoliticaAuth);

        // Renueva la sesión antes de que venza (la app lo hace sola). No aplica a tokens faciales.
        group.MapPost("/renovar", async (ClaimsPrincipal principal, IAuthService service, CancellationToken ct) =>
        {
            if (principal.FindFirstValue("face_verified") == "true")
                return Results.BadRequest(new { error = "El token facial no se renueva.", codigo = "token_facial" });
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var id))
                return Results.Unauthorized();
            return await service.RenovarAsync(id, ct) is { } r ? Results.Ok(r) : Results.Unauthorized();
        }).RequireAuthorization();

        // Recuperación de contraseña: siempre responde igual para no revelar qué correos existen.
        group.MapPost("/recuperar", async (RecuperarRequest request, IAuthService service, IEnviadorCorreo correo, CancellationToken ct) =>
        {
            if (!correo.Configurado)
                return Results.Json(new
                {
                    error = "La recuperación por correo no está disponible. Contacta al administrador.",
                    codigo = "correo_no_configurado"
                }, statusCode: StatusCodes.Status503ServiceUnavailable);
            await service.SolicitarRecuperacionAsync(request.Email ?? "", ct);
            return Results.Accepted(value: new
            {
                mensaje = "Si el correo está registrado, recibirás un código de 6 dígitos válido por 15 minutos."
            });
        }).RequireRateLimiting(PoliticaAuth);

        group.MapPost("/restablecer", async (RestablecerRequest request, IAuthService service, CancellationToken ct) =>
        {
            var error = await service.RestablecerAsync(request.Email ?? "", request.Codigo ?? "", request.NuevaPassword ?? "", ct);
            return error is null
                ? Results.Ok(new { mensaje = "Contraseña actualizada. Ya puedes iniciar sesión." })
                : Results.BadRequest(new { error, codigo = "restablecer_invalido" });
        }).RequireRateLimiting(PoliticaAuth);

        // Token de notificaciones push del celular (null para dejar de recibirlas).
        group.MapPut("/me/push-token", async (PushTokenRequest request, ClaimsPrincipal principal, IAuthService service, CancellationToken ct) =>
        {
            if (!int.TryParse(principal.FindFirstValue(ClaimTypes.NameIdentifier), out var id))
                return Results.Unauthorized();
            if (request.Token is { Length: > 200 })
                return Results.BadRequest(new { error = "Token push no válido.", codigo = "push_token_invalido" });
            return await service.GuardarPushTokenAsync(id, request.Token, ct) ? Results.NoContent() : Results.NotFound();
        }).RequireAuthorization();

        // Administrador: liga la etiqueta de Custom Vision (nombre de la persona en customvision.ai) a un usuario.
        group.MapPut("/usuarios/{id:int}/etiqueta-facial", async (
            int id, EtiquetaFacialRequest request, IAuthService service, CancellationToken ct) =>
        {
            var error = await service.AsignarEtiquetaFacialAsync(id, request.Etiqueta, ct);
            return error switch
            {
                null => Results.NoContent(),
                "Usuario no encontrado." => Results.NotFound(new { error }),
                _ => Results.BadRequest(new { error, codigo = "etiqueta_invalida" })
            };
        }).RequireAuthorization(p => p.RequireRole("Administrador"));

        group.MapPost("/login-rostro", async (
            [FromForm] FaceLoginForm? form,
            IAuthService service,
            CancellationToken ct) =>
        {
            if (form?.Foto is null)
                return Results.BadRequest(new { error = "Debes enviar una fotografía en el campo Foto." });

            await using var memory = new MemoryStream();
            await form.Foto.CopyToAsync(memory, ct);

            var result = await service.LoginConRostroAsync(memory.ToArray(), ct);
            return result.Respuesta is not null
                ? Results.Ok(result.Respuesta)
                : Results.Json(new { error = result.Error }, statusCode: StatusCodes.Status401Unauthorized);
        })
        .DisableAntiforgery()
        .RequireRateLimiting(PoliticaAuth);

        group.MapGet("/me", async (ClaimsPrincipal principal, IAuthService service) =>
        {
            var claim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
            if (!int.TryParse(claim, out var id)) return Results.Unauthorized();

            return await service.ObtenerAsync(id) is { } usuario
                ? Results.Ok(usuario)
                : Results.NotFound();
        }).RequireAuthorization();

        group.MapGet("/me/foto-url", async (ClaimsPrincipal principal, IAuthService auth, IBlobStorageService blob) =>
        {
            var claim = principal.FindFirstValue(ClaimTypes.NameIdentifier);
            if (!int.TryParse(claim, out var id)) return Results.Unauthorized();
            var usuario = await auth.ObtenerAsync(id);
            if (usuario is null) return Results.NotFound();
            if (string.IsNullOrWhiteSpace(usuario.FotoUrl))
                return Results.NotFound(new { error = "El usuario no tiene fotografía almacenada." });
            var url = await blob.CreateReadSasUrlAsync(usuario.FotoUrl, TimeSpan.FromMinutes(5));
            return Results.Ok(new { url, expiraEnMinutos = 5 });
        }).RequireAuthorization();
    }
}
