using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using LockerSmart.Application.DTOs;
using LockerSmart.Application.Interfaces;
using LockerSmart.Domain.Entities;
using LockerSmart.Domain.Enums;
using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;
using Microsoft.IdentityModel.Tokens;

namespace LockerSmart.Infrastructure.Services;

public class AuthService(
    AppDbContext db,
    IConfiguration cfg,
    IBlobStorageService blobStorage,
    ILogger<AuthService> logger,
    IFaceRecognitionService? faceService = null,
    IEnviadorCorreo? correo = null) : IAuthService
{
    private const int MinutosCodigo = 15;
    private const int MaxIntentosCodigo = 5;

    /// <summary>Política de contraseña: mínimo 8 caracteres, con al menos una letra y un número.</summary>
    public static string? ValidarPassword(string? password)
    {
        if (string.IsNullOrEmpty(password) || password.Length < 8 ||
            !password.Any(char.IsLetter) || !password.Any(char.IsDigit))
            return "La contraseña debe tener al menos 8 caracteres e incluir letras y números.";
        return password.Length > 128 ? "La contraseña es demasiado larga." : null;
    }

    public async Task<(AuthResponse?, string?)> RegistrarAsync(
        RegistroRequest r, byte[]? foto = null, string? contentType = null, CancellationToken cancellationToken = default)
    {
        var email = (r.Email ?? "").Trim().ToLowerInvariant();

        if (string.IsNullOrWhiteSpace(r.Nombre) || !email.Contains('@') ||
            string.IsNullOrWhiteSpace(r.Password) || r.Password.Length < 8)
        {
            logger.LogWarning("Registro rechazado. Motivo={Motivo}", "datos_invalidos");
            return (null, "Revisa nombre, correo y contraseña (mínimo 8 caracteres).");
        }
        if (ValidarPassword(r.Password) is { } errorPassword)
        {
            logger.LogWarning("Registro rechazado. Motivo={Motivo}", "password_debil");
            return (null, errorPassword);
        }

        var tieneFoto = foto is { Length: > 0 };

        if (tieneFoto)
        {
            logger.LogInformation(
                "Registro con fotografía recibido. TamanoBytes={TamanoBytes} ContentType={ContentType}",
                foto!.Length,
                contentType);
        }

        if (tieneFoto && (!FaceRecognitionEnabled || faceService is null))
        {
            logger.LogWarning("Registro con fotografía rechazado. Motivo={Motivo}", "face_deshabilitado");
            return (null, "El registro con fotografía está temporalmente deshabilitado. Regístrate sin fotografía o intenta más tarde.");
        }

        if (tieneFoto && !EsImagenValida(foto!, contentType))
        {
            logger.LogWarning(
                "Fotografía rechazada. Motivo={Motivo} TamanoBytes={TamanoBytes} ContentType={ContentType}",
                "formato_o_tamano_invalido",
                foto!.Length,
                contentType);
            return (null, "La fotografía debe ser JPG o PNG válida y pesar máximo 5 MB.");
        }

        if (tieneFoto)
        {
            logger.LogInformation(
                "Fotografía validada. TamanoBytes={TamanoBytes} ContentType={ContentType}",
                foto!.Length,
                contentType);
        }

        if (await db.Usuarios.AnyAsync(u => u.Email == email, cancellationToken))
        {
            logger.LogWarning("Registro rechazado. Motivo={Motivo}", "email_duplicado");
            return (null, "Ese correo ya está registrado.");
        }

        var usuario = new Usuario
        {
            Nombre = r.Nombre.Trim(),
            Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(r.Password),
            Rol = Rol.Usuario
        };

        db.Usuarios.Add(usuario);
        await db.SaveChangesAsync(cancellationToken);

        if (!tieneFoto)
            return (CrearRespuesta(usuario), null);

        using var scope = logger.BeginScope(new Dictionary<string, object?>
        {
            ["Operacion"] = "RegistroFotografia",
            ["UsuarioId"] = usuario.Id
        });

        string? blobName = null;
        var etapa = "subir_foto";

        try
        {
            await using var stream = new MemoryStream(foto!);
            blobName = await blobStorage.UploadAsync(stream, contentType!, cancellationToken);
            logger.LogInformation("Fotografía subida a Blob. Blob={Blob}", blobName);
            usuario.FotoUrl = blobName;

            etapa = "generar_sas";
            var sasUrl = await blobStorage.CreateReadSasUrlAsync(blobName, TimeSpan.FromMinutes(10), cancellationToken);
            logger.LogInformation("SAS de lectura generada. VigenciaMinutos={VigenciaMinutos}", 10);

            etapa = "registrar_rostro";
            usuario.FaceId = await faceService!.RegisterPersonAsync(
                $"usuario-{usuario.Id}-{usuario.Nombre}", sasUrl, cancellationToken);
            logger.LogInformation("Rostro registrado en Azure Face.");

            etapa = "guardar_face_id";
            await db.SaveChangesAsync(cancellationToken);
            logger.LogInformation("Registro con fotografía completado.");

            return (CrearRespuesta(usuario), null);
        }
        catch (Exception ex)
        {
            logger.LogError(
                ex,
                "Registro con fotografía falló. Etapa={Etapa} TipoExcepcion={TipoExcepcion}",
                etapa,
                ex.GetType().FullName);

            if (blobName is not null)
            {
                try
                {
                    await blobStorage.DeleteAsync(blobName, CancellationToken.None);
                    logger.LogInformation("Limpieza de blob completada. Blob={Blob}", blobName);
                }
                catch (Exception limpieza)
                {
                    logger.LogError(limpieza, "Limpieza de blob falló. Blob={Blob}", blobName);
                }
            }

            try
            {
                db.Usuarios.Remove(usuario);
                await db.SaveChangesAsync(CancellationToken.None);
                logger.LogInformation("Limpieza de usuario completada. UsuarioId={UsuarioId}", usuario.Id);
            }
            catch (Exception limpieza)
            {
                logger.LogError(limpieza, "Limpieza de usuario falló. UsuarioId={UsuarioId}", usuario.Id);
            }

            return (null, "No se pudo completar el registro de la fotografía. Intenta nuevamente.");
        }
    }

    public async Task<AuthResponse?> LoginAsync(LoginRequest r, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(r.Email) || string.IsNullOrEmpty(r.Password))
            return null;

        var email = r.Email.Trim().ToLowerInvariant();
        var usuario = await db.Usuarios.FirstOrDefaultAsync(x => x.Email == email, cancellationToken);

        return usuario is not null && BCrypt.Net.BCrypt.Verify(r.Password, usuario.PasswordHash)
            ? CrearRespuesta(usuario)
            : null;
    }

    public async Task<AuthResponse?> RenovarAsync(int usuarioId, CancellationToken cancellationToken = default)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == usuarioId, cancellationToken);
        return usuario is null ? null : CrearRespuesta(usuario);
    }

    public async Task SolicitarRecuperacionAsync(string email, CancellationToken cancellationToken = default)
    {
        email = (email ?? "").Trim().ToLowerInvariant();
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Email == email, cancellationToken);
        if (usuario is null || !email.Contains('@'))
        {
            logger.LogInformation("Recuperación solicitada para un correo no registrado.");
            return;
        }
        if (correo is not { Configurado: true })
        {
            logger.LogError("Recuperación de contraseña sin servicio de correo configurado (Correo:Smtp).");
            return;
        }

        var codigo = System.Security.Cryptography.RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        usuario.ResetCodigoHash = BCrypt.Net.BCrypt.HashPassword(codigo);
        usuario.ResetExpiraUtc = DateTime.UtcNow.AddMinutes(MinutosCodigo);
        usuario.ResetIntentos = 0;
        await db.SaveChangesAsync(cancellationToken);
        await correo.EnviarAsync(usuario.Email, "LockerSmart: código para restablecer tu contraseña",
            $"Hola {usuario.Nombre}:{Environment.NewLine}{Environment.NewLine}Tu código es {codigo}. " +
            $"Vence en {MinutosCodigo} minutos.{Environment.NewLine}" +
            "Si no lo solicitaste, ignora este correo.", cancellationToken);
    }

    public async Task<string?> RestablecerAsync(
        string email, string codigo, string nuevaPassword, CancellationToken cancellationToken = default)
    {
        const string invalido = "El código no es válido o ya venció. Solicita uno nuevo.";
        email = (email ?? "").Trim().ToLowerInvariant();
        if (ValidarPassword(nuevaPassword) is { } error) return error;
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Email == email, cancellationToken);
        if (usuario?.ResetCodigoHash is null || usuario.ResetExpiraUtc is null ||
            usuario.ResetExpiraUtc < DateTime.UtcNow || usuario.ResetIntentos >= MaxIntentosCodigo)
            return invalido;

        if (!BCrypt.Net.BCrypt.Verify((codigo ?? "").Trim(), usuario.ResetCodigoHash))
        {
            usuario.ResetIntentos++;
            await db.SaveChangesAsync(cancellationToken);
            return invalido;
        }

        usuario.PasswordHash = BCrypt.Net.BCrypt.HashPassword(nuevaPassword);
        usuario.ResetCodigoHash = null;
        usuario.ResetExpiraUtc = null;
        usuario.ResetIntentos = 0;
        await db.SaveChangesAsync(cancellationToken);
        logger.LogInformation("Contraseña restablecida para el usuario {UsuarioId}", usuario.Id);
        return null;
    }

    public async Task<bool> GuardarPushTokenAsync(int usuarioId, string? pushToken, CancellationToken cancellationToken = default)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == usuarioId, cancellationToken);
        if (usuario is null) return false;
        // Un mismo celular no debe recibir avisos de dos cuentas.
        if (!string.IsNullOrWhiteSpace(pushToken))
            await db.Usuarios.Where(u => u.PushToken == pushToken && u.Id != usuarioId)
                .ExecuteUpdateAsync(x => x.SetProperty(u => u.PushToken, (string?)null), cancellationToken);
        usuario.PushToken = string.IsNullOrWhiteSpace(pushToken) ? null : pushToken.Trim();
        await db.SaveChangesAsync(cancellationToken);
        return true;
    }

    public async Task<FaceLoginResult> LoginConRostroAsync(
        byte[] foto, CancellationToken cancellationToken = default)
    {
        if (!FaceRecognitionEnabled || faceService is null)
            return new(null, "El inicio de sesión facial está temporalmente deshabilitado. Intenta nuevamente más tarde.");

        if (foto.Length == 0 || foto.Length > 5 * 1024 * 1024)
            return new(null, "La imagen está vacía o supera los 5 MB.");

        try
        {
            var personId = await faceService.IdentifyPersonAsync(foto, cancellationToken);
            if (string.IsNullOrWhiteSpace(personId))
                return new(null, "No se reconoció un rostro registrado.");

            var usuario = await db.Usuarios.FirstOrDefaultAsync(
                x => x.FaceId == personId, cancellationToken)
                ?? await VincularPorEtiquetaAsync(personId, cancellationToken);

            return usuario is null
                ? new(null, "El rostro no está asociado a una cuenta activa.")
                : new(CrearRespuesta(usuario, faceVerified: true), null);
        }
        catch (Exception)
        {
            return new(null, "No fue posible validar el rostro en este momento. Intenta nuevamente.");
        }
    }

    /// <summary>
    /// Custom Vision: si la etiqueta reconocida aún no está ligada a nadie, se liga al único usuario
    /// cuyo correo o nombre coincide con ella (p. ej. etiquetas creadas a mano en customvision.ai).
    /// </summary>
    private async Task<Usuario?> VincularPorEtiquetaAsync(string etiqueta, CancellationToken ct)
    {
        var buscada = etiqueta.Trim().ToLower();
        var candidatos = await db.Usuarios
            .Where(u => u.FaceId == null && (u.Email.ToLower() == buscada || u.Nombre.ToLower() == buscada))
            .Take(2)
            .ToListAsync(ct);
        if (candidatos.Count != 1) return null;

        candidatos[0].FaceId = etiqueta;
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Etiqueta facial {Etiqueta} vinculada al usuario {UsuarioId}.", etiqueta, candidatos[0].Id);
        return candidatos[0];
    }

    public async Task<string?> AsignarEtiquetaFacialAsync(int usuarioId, string? etiqueta, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.FindAsync([usuarioId], ct);
        if (usuario is null) return "Usuario no encontrado.";

        var valor = string.IsNullOrWhiteSpace(etiqueta) ? null : etiqueta.Trim();
        if (valor is { Length: > 100 }) return "La etiqueta es demasiado larga.";
        if (valor is not null && await db.Usuarios.AnyAsync(u => u.Id != usuarioId && u.FaceId == valor, ct))
            return "Esa etiqueta ya está asignada a otro usuario.";

        usuario.FaceId = valor;
        await db.SaveChangesAsync(ct);
        return null;
    }

    public async Task<UsuarioDto?> ObtenerAsync(int id)
    {
        var usuario = await db.Usuarios.FindAsync(id);
        return usuario is null ? null : ADto(usuario);
    }

    private bool FaceRecognitionEnabled =>
        bool.TryParse(cfg["FaceRecognition:Enabled"], out var enabled) && enabled;

    private static bool EsImagenValida(byte[] foto, string? contentType)
    {
        if (foto.Length < 8 || foto.Length > 5 * 1024 * 1024)
            return false;

        return contentType switch
        {
            "image/jpeg" =>
                foto.Length >= 3 &&
                foto[0] == 0xFF &&
                foto[1] == 0xD8 &&
                foto[2] == 0xFF,

            "image/png" =>
                foto.Length >= 8 &&
                foto[0] == 0x89 &&
                foto[1] == 0x50 &&
                foto[2] == 0x4E &&
                foto[3] == 0x47 &&
                foto[4] == 0x0D &&
                foto[5] == 0x0A &&
                foto[6] == 0x1A &&
                foto[7] == 0x0A,

            _ => false
        };
    }

    private static UsuarioDto ADto(Usuario u) =>
        new(u.Id, u.Nombre, u.Email, u.Rol.ToString(), u.FaceId != null, u.FotoUrl);

    //private AuthResponse CrearRespuesta(Usuario u) => new(GenerarToken(u), ADto(u));
    private AuthResponse CrearRespuesta(
    Usuario u,
    bool faceVerified = false)
    {
        return new AuthResponse(
            GenerarToken(u, faceVerified),
            ADto(u),
            faceVerified ? GenerarToken(u, false) : null);
    }

    private string GenerarToken(Usuario u, bool faceVerified)
    {
        var jwtKey = cfg["Jwt:Key"] ??
            throw new InvalidOperationException("Falta configurar Jwt:Key.");

        if (Encoding.UTF8.GetByteCount(jwtKey) < 32)
            throw new InvalidOperationException("Jwt:Key debe tener al menos 32 bytes.");

        var key = new SymmetricSecurityKey(
            Encoding.UTF8.GetBytes(jwtKey));

        var claims = new List<Claim>
        {
            new Claim(ClaimTypes.NameIdentifier, u.Id.ToString()),
            new Claim(ClaimTypes.Name, u.Nombre),
            new Claim(ClaimTypes.Email, u.Email),
            new Claim(ClaimTypes.Role, u.Rol.ToString())
        };

        if (faceVerified)
            claims.Add(new Claim("face_verified", "true"));

        var expiracion = faceVerified
            ? DateTime.UtcNow.AddMinutes(10)
            : DateTime.UtcNow.AddHours(8);

        var jwt = new JwtSecurityToken(
            issuer: cfg["Jwt:Issuer"],
            audience: cfg["Jwt:Audience"],
            claims: claims,
            expires: expiracion,
            signingCredentials: new SigningCredentials(
                key,
                SecurityAlgorithms.HmacSha256));

        return new JwtSecurityTokenHandler().WriteToken(jwt);
    }

    
}
