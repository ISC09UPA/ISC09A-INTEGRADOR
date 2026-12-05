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
/// "Olvidé mi contraseña": código de 6 dígitos al correo con las mismas reglas que la verificación
/// (hash PBKDF2, vence en 15 min, 5 intentos, 1 por minuto). No revela si el correo existe: responde lo mismo
/// si no existe, si no está verificada o si falló el envío del correo.
/// </summary>
public sealed class RecuperacionService(
    InvernaderoDbContext db,
    INotificadorCodigoVerificacion notificador,
    TimeProvider tiempo,
    ILogger<RecuperacionService> logger,
    ICacheSesiones? sesiones = null) : IRecuperacionService
{
    public const string MensajeEnviado =
        "Si el correo está registrado, te enviamos un código de 6 dígitos. Vence en 15 minutos.";
    private const string MensajeCodigoInvalido = "El código es incorrecto o ya venció. Pide uno nuevo.";

    private DateTime Ahora => tiempo.GetUtcNow().UtcDateTime;

    public async Task<RecuperacionPendienteDto> SolicitarAsync(string email, CancellationToken ct = default)
    {
        var respuesta = new RecuperacionPendienteDto
        {
            Mensaje = MensajeEnviado,
            ReenviarEnSegundos = (int)RegistroService.EsperaReenvio.TotalSeconds
        };

        var correo = UsuarioService.Normalizar(email);
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Email == correo, ct);
        // Misma respuesta si no existe, está inactiva o sin verificar, o si pidió otro código hace menos de 1 min
        if (usuario is not { Activo: true, EmailVerificado: true })
            return respuesta;
        if (usuario.CodigoRecuperacionExpira is { } expira &&
            expira - RegistroService.VigenciaCodigo + RegistroService.EsperaReenvio > Ahora)
            return respuesta;

        var anterior = (usuario.CodigoRecuperacionHash, usuario.CodigoRecuperacionExpira, usuario.IntentosRecuperacion);
        var codigo = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
        usuario.CodigoRecuperacionHash = ContrasenaHasher.Hashear(codigo);
        usuario.CodigoRecuperacionExpira = Ahora + RegistroService.VigenciaCodigo;
        usuario.IntentosRecuperacion = 0;
        await db.SaveChangesAsync(ct);

        try
        {
            await notificador.EnviarCodigoRecuperacionAsync(usuario.Email, usuario.Nombre, codigo, RegistroService.VigenciaCodigo, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // Se regresa el código anterior (así no hay que esperar el minuto) y se responde igual que si el correo
            // no existiera: un error distinto revelaría qué cuentas están registradas
            logger.LogError(ex, "No se pudo enviar el código para restablecer la contraseña");
            (usuario.CodigoRecuperacionHash, usuario.CodigoRecuperacionExpira, usuario.IntentosRecuperacion) = anterior;
            await db.SaveChangesAsync(CancellationToken.None);
        }
        return respuesta;
    }

    public async Task<UsuarioDto> RestablecerAsync(string email, string codigo, string nueva, CancellationToken ct = default)
    {
        var correo = UsuarioService.Normalizar(email);
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Email == correo, ct);
        if (usuario is not { Activo: true, EmailVerificado: true } || usuario.CodigoRecuperacionExpira is null)
            throw new CodigoVerificacionException(MensajeCodigoInvalido);
        if (usuario.CodigoRecuperacionHash is null)
            throw new CodigoVerificacionException("Ya no quedan intentos con este código. Pide uno nuevo.");
        if (usuario.CodigoRecuperacionExpira <= Ahora)
            throw new CodigoVerificacionException("El código venció. Pide uno nuevo.");

        // El intento se cuenta en la base antes de comparar (atómico): peticiones en paralelo no suman más de 5
        var contado = await db.Usuarios
            .Where(u => u.Id == usuario.Id && u.IntentosRecuperacion < RegistroService.MaxIntentos && u.CodigoRecuperacionHash != null)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.IntentosRecuperacion, u => u.IntentosRecuperacion + 1), ct);
        if (contado == 0)
            throw new CodigoVerificacionException("Ya no quedan intentos con este código. Pide uno nuevo.");

        await db.Entry(usuario).ReloadAsync(ct);
        if (ContrasenaHasher.Verificar(codigo, usuario.CodigoRecuperacionHash ?? string.Empty))
        {
            usuario.PasswordHash = ContrasenaHasher.Hashear(nueva);
            usuario.SelloSeguridad = Usuario.NuevoSello(); // las sesiones abiertas (quizá de otra persona) dejan de servir
            usuario.CodigoRecuperacionHash = null;
            usuario.CodigoRecuperacionExpira = null;
            usuario.IntentosRecuperacion = 0;
            await db.SaveChangesAsync(ct);
            sesiones?.Invalidar(usuario.Id);
            return UsuarioService.ADto(usuario);
        }

        var restantes = RegistroService.MaxIntentos - usuario.IntentosRecuperacion;
        if (restantes <= 0)
        {
            usuario.CodigoRecuperacionHash = null; // se conserva la fecha para la espera del reenvío
            await db.SaveChangesAsync(ct);
            throw new CodigoVerificacionException("Código incorrecto. Ya no quedan intentos: pide un código nuevo.");
        }
        throw new CodigoVerificacionException(
            $"Código incorrecto. Te {(restantes == 1 ? "queda 1 intento" : $"quedan {restantes} intentos")}.");
    }
}
