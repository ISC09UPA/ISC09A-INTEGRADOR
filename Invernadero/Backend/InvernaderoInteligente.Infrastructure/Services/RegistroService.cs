using InvernaderoInteligente.Application.Seguridad;
using System.Security.Cryptography;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// Registro público con verificación de correo: código de 6 dígitos guardado como hash (PBKDF2),
/// la cuenta nace como "visitante" (solo ver) hasta que un admin le sube el rol;
/// vence en 15 min, máximo 5 intentos, 1 reenvío por minuto; las cuentas sin verificar se borran a las 24 h.
/// </summary>
public sealed class RegistroService(
    InvernaderoDbContext db,
    INotificadorCodigoVerificacion notificador,
    TimeProvider tiempo,
    ILogger<RegistroService> logger) : IRegistroService
{
    public static readonly TimeSpan VigenciaCodigo = TimeSpan.FromMinutes(15);
    public static readonly TimeSpan EsperaReenvio = TimeSpan.FromMinutes(1);
    public static readonly TimeSpan VidaSinVerificar = TimeSpan.FromHours(24);
    public const int MaxIntentos = 5;

    private const string MensajeEnviado = "Te enviamos un código de 6 dígitos a tu correo. Vence en 15 minutos.";
    private const string MensajeYaRegistrado = "Ese correo ya está registrado. Inicia sesión o usa otro correo.";
    private const string MensajeCodigoInvalido = "El código es incorrecto o ya venció. Pide uno nuevo.";

    private DateTime Ahora => tiempo.GetUtcNow().UtcDateTime;

    public async Task<RegistroPendienteDto> RegistrarAsync(RegistroDto dto, CancellationToken ct = default)
    {
        var correo = UsuarioService.Normalizar(dto.Email);
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Email == correo, ct);
        if (usuario is { EmailVerificado: true })
            throw new RegistroDuplicadoException(MensajeYaRegistrado);

        var nuevo = usuario is null;
        if (usuario is null)
        {
            usuario = new Usuario { Email = correo, Rol = Roles.Visitante, Activo = true, RecibirAlertas = true, CreadoEn = Ahora };
            db.Usuarios.Add(usuario);
        }
        else
        {
            // Se registró antes y no verificó: se toman los datos nuevos (sigue sin poder entrar hasta verificar)
            ValidarEsperaReenvio(usuario);
            usuario.CreadoEn = Ahora; // las 24 h para verificar cuentan desde este registro
        }
        usuario.Nombre = dto.Nombre.Trim();
        usuario.PasswordHash = ContrasenaHasher.Hashear(dto.Password);
        usuario.EmailVerificado = false;
        var codigo = PrepararCodigo(usuario);

        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ErroresBd.EsDuplicado(ex))
        {
            throw new RegistroDuplicadoException(MensajeYaRegistrado);
        }

        try
        {
            await notificador.EnviarCodigoAsync(usuario.Email, usuario.Nombre, codigo, VigenciaCodigo, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "No se pudo enviar el código de verificación");
            if (nuevo)
            {
                // Sin correo no hay forma de verificar: se deshace el alta para que pueda intentar de nuevo
                db.Usuarios.Remove(usuario);
                await db.SaveChangesAsync(CancellationToken.None);
            }
            else
            {
                // Que el próximo intento no tenga que esperar el minuto
                usuario.CodigoVerificacionExpira = Ahora - EsperaReenvio + VigenciaCodigo;
                await db.SaveChangesAsync(CancellationToken.None);
            }
            throw new CorreoNoDisponibleException("No se pudo enviar el correo con el código. Inténtalo de nuevo en unos minutos.", ex);
        }

        return Pendiente(usuario);
    }

    public async Task<UsuarioDto> VerificarAsync(string email, string codigo, CancellationToken ct = default)
    {
        var correo = UsuarioService.Normalizar(email);
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Email == correo, ct)
            ?? throw new CodigoVerificacionException(MensajeCodigoInvalido);
        if (usuario.EmailVerificado)
            throw new RegistroDuplicadoException("Tu correo ya está verificado. Inicia sesión.");
        if (usuario.CodigoVerificacionHash is null || usuario.CodigoVerificacionExpira is null)
            throw new CodigoVerificacionException("Ya no quedan intentos con este código. Pide uno nuevo.");
        if (usuario.CodigoVerificacionExpira <= Ahora)
            throw new CodigoVerificacionException("El código venció. Pide uno nuevo.");

        // El intento se cuenta en la base antes de comparar (atómico): peticiones en paralelo no suman más de 5
        var contado = await db.Usuarios
            .Where(u => u.Id == usuario.Id && u.IntentosVerificacion < MaxIntentos && u.CodigoVerificacionHash != null)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.IntentosVerificacion, u => u.IntentosVerificacion + 1), ct);
        if (contado == 0)
            throw new CodigoVerificacionException("Ya no quedan intentos con este código. Pide uno nuevo.");

        await db.Entry(usuario).ReloadAsync(ct);
        if (ContrasenaHasher.Verificar(codigo, usuario.CodigoVerificacionHash ?? string.Empty))
        {
            usuario.EmailVerificado = true;
            usuario.CodigoVerificacionHash = null;
            usuario.CodigoVerificacionExpira = null;
            usuario.IntentosVerificacion = 0;
            await db.SaveChangesAsync(ct);
            return UsuarioService.ADto(usuario);
        }

        var restantes = MaxIntentos - usuario.IntentosVerificacion;
        if (restantes <= 0)
        {
            // Agotado: el código deja de servir (se conserva la fecha para la espera del reenvío)
            usuario.CodigoVerificacionHash = null;
            await db.SaveChangesAsync(ct);
            throw new CodigoVerificacionException("Código incorrecto. Ya no quedan intentos: pide un código nuevo.");
        }
        throw new CodigoVerificacionException(
            $"Código incorrecto. Te {(restantes == 1 ? "queda 1 intento" : $"quedan {restantes} intentos")}.");
    }

    public async Task<RegistroPendienteDto> ReenviarCodigoAsync(string email, CancellationToken ct = default)
    {
        var correo = UsuarioService.Normalizar(email);
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Email == correo, ct);
        if (usuario is null)
            throw new CodigoVerificacionException("No hay un registro pendiente con ese correo. Crea tu cuenta de nuevo.");
        if (usuario.EmailVerificado)
            throw new RegistroDuplicadoException("Tu correo ya está verificado. Inicia sesión.");

        ValidarEsperaReenvio(usuario);
        var anterior = (usuario.CodigoVerificacionHash, usuario.CodigoVerificacionExpira, usuario.IntentosVerificacion);
        var codigo = PrepararCodigo(usuario);
        await db.SaveChangesAsync(ct);

        try
        {
            await notificador.EnviarCodigoAsync(usuario.Email, usuario.Nombre, codigo, VigenciaCodigo, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "No se pudo reenviar el código de verificación");
            // El código que sí le llegó antes sigue valiendo
            (usuario.CodigoVerificacionHash, usuario.CodigoVerificacionExpira, usuario.IntentosVerificacion) = anterior;
            await db.SaveChangesAsync(CancellationToken.None);
            throw new CorreoNoDisponibleException("No se pudo enviar el correo con el código. Inténtalo de nuevo en unos minutos.", ex);
        }
        return Pendiente(usuario);
    }

    public Task<int> BorrarSinVerificarAsync(CancellationToken ct = default)
    {
        var limite = Ahora - VidaSinVerificar;
        return db.Usuarios.Where(u => !u.EmailVerificado && u.CreadoEn < limite).ExecuteDeleteAsync(ct);
    }

    /// <summary>Cuándo se envió el último código (se deduce del vencimiento: no hace falta otra columna).</summary>
    private DateTime? EnviadoEn(Usuario u) => u.CodigoVerificacionExpira - VigenciaCodigo;

    private int SegundosParaReenviar(Usuario u) =>
        EnviadoEn(u) is { } enviado ? Math.Max(0, (int)Math.Ceiling((enviado + EsperaReenvio - Ahora).TotalSeconds)) : 0;

    private void ValidarEsperaReenvio(Usuario u)
    {
        var segundos = SegundosParaReenviar(u);
        if (segundos > 0)
            throw new EsperaReenvioException(segundos);
    }

    private string PrepararCodigo(Usuario u)
    {
        var codigo = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        u.CodigoVerificacionHash = ContrasenaHasher.Hashear(codigo);
        u.CodigoVerificacionExpira = Ahora + VigenciaCodigo;
        u.IntentosVerificacion = 0;
        return codigo;
    }

    private RegistroPendienteDto Pendiente(Usuario u) => new()
    {
        Email = u.Email,
        CodigoExpiraEn = DateTime.SpecifyKind(u.CodigoVerificacionExpira!.Value, DateTimeKind.Utc),
        ReenviarEnSegundos = SegundosParaReenviar(u),
        Mensaje = MensajeEnviado
    };
}

/// <summary>Solo para desarrollo local sin ACS: escribe el código en el log en vez de mandarlo.</summary>
public sealed class CodigoEnLogNotificador(ILogger<CodigoEnLogNotificador> logger) : INotificadorCodigoVerificacion
{
    public Task EnviarCodigoAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default)
    {
        // Solo existe en desarrollo local sin ACS (Program.cs): es la única forma de ver el código
        logger.LogWarning("[DESARROLLO] Código de verificación para {Email}: {Codigo}", Privacidad.EnmascararCorreo(email), codigo);
        return Task.CompletedTask;
    }

    public Task EnviarCodigoRecuperacionAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default)
    {
        logger.LogWarning("[DESARROLLO] Código para restablecer la contraseña de {Email}: {Codigo}", Privacidad.EnmascararCorreo(email), codigo);
        return Task.CompletedTask;
    }
}
