using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Infrastructure.Services;

public sealed class UsuarioService(InvernaderoDbContext db, ICacheSesiones? sesiones = null) : IUsuarioService
{
    // Hash de relleno: si el correo no existe se calcula igual un PBKDF2 (mismo tiempo de respuesta)
    private static readonly string HashRelleno = ContrasenaHasher.Hashear(Guid.NewGuid().ToString());

    public async Task<UsuarioDto?> ValidarAsync(string email, string password, CancellationToken ct = default)
    {
        var correo = Normalizar(email);
        var usuario = await db.Usuarios.AsNoTracking().FirstOrDefaultAsync(u => u.Email == correo, ct);
        var valida = ContrasenaHasher.Verificar(password, usuario?.PasswordHash ?? HashRelleno);
        if (usuario is not { Activo: true } || !valida)
            return null;
        // Solo se avisa con la contraseña correcta: así no se revela qué correos están pendientes
        if (!usuario.EmailVerificado)
            throw new CorreoNoVerificadoException(usuario.Email);
        return ADto(usuario);
    }

    public async Task<UsuarioDto?> ObtenerAsync(int id, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id, ct);
        return usuario is null ? null : ADto(usuario);
    }

    public async Task<IReadOnlyList<UsuarioDto>> ListarAsync(CancellationToken ct = default) =>
        (await db.Usuarios.AsNoTracking().OrderBy(u => u.Nombre).ToListAsync(ct)).Select(ADto).ToList();

    public async Task<UsuarioDto> CrearAsync(CrearUsuarioDto dto, CancellationToken ct = default)
    {
        var correo = Normalizar(dto.Email);
        if (await db.Usuarios.AnyAsync(u => u.Email == correo, ct))
            throw new RegistroDuplicadoException($"Ya existe un usuario con el correo {correo}.");

        // Las cuentas que crea un admin no pasan por la verificación de correo
        var usuario = new Usuario
        {
            Nombre = dto.Nombre.Trim(),
            Email = correo,
            PasswordHash = ContrasenaHasher.Hashear(dto.Password),
            Rol = dto.Rol
        };
        db.Usuarios.Add(usuario);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ErroresBd.EsDuplicado(ex))
        {
            throw new RegistroDuplicadoException($"Ya existe un usuario con el correo {correo}.");
        }
        return ADto(usuario);
    }

    public async Task<UsuarioDto?> ActualizarAsync(int id, ActualizarUsuarioDto dto, int idSolicitante, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == id, ct);
        if (usuario is null)
            return null;

        // Nadie cambia su propio rol (ni para subirlo ni para bajarlo): siempre lo hace otro admin
        if (id == idSolicitante && dto.Rol is not null && dto.Rol != usuario.Rol)
            throw new OperacionNoPermitidaException("No puedes cambiar tu propio rol.");

        var pierdeAdmin = usuario.Rol == Roles.Admin &&
            ((dto.Rol is not null && dto.Rol != Roles.Admin) || dto.Activo == false);
        if (pierdeAdmin && id == idSolicitante)
            throw new OperacionNoPermitidaException("No puedes quitarte el rol de admin ni desactivar tu propia cuenta.");
        if (pierdeAdmin && !await HayOtroAdminActivoAsync(id, ct))
            throw new OperacionNoPermitidaException("Debe quedar al menos un admin activo.");

        // Cambiar rol, desactivar o poner otra contraseña invalida las sesiones abiertas de ese usuario
        var invalidaSesiones = (dto.Rol is not null && dto.Rol != usuario.Rol) ||
                               (dto.Activo == false && usuario.Activo) ||
                               dto.Password is not null;
        if (dto.Nombre is not null) usuario.Nombre = dto.Nombre.Trim();
        if (dto.Rol is not null) usuario.Rol = dto.Rol;
        if (dto.Activo is not null) usuario.Activo = dto.Activo.Value;
        if (dto.Password is not null) usuario.PasswordHash = ContrasenaHasher.Hashear(dto.Password);
        if (invalidaSesiones) usuario.SelloSeguridad = Usuario.NuevoSello();
        await db.SaveChangesAsync(ct);
        sesiones?.Invalidar(id);
        return ADto(usuario);
    }

    public async Task<bool> EliminarAsync(int id, int idSolicitante, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == id, ct);
        if (usuario is null)
            return false;
        if (id == idSolicitante)
            throw new OperacionNoPermitidaException("No puedes eliminar tu propia cuenta.");
        if (usuario.Rol == Roles.Admin && !await HayOtroAdminActivoAsync(id, ct))
            throw new OperacionNoPermitidaException("Debe quedar al menos un admin activo.");

        db.Usuarios.Remove(usuario);
        await db.SaveChangesAsync(ct);
        sesiones?.Invalidar(id);
        return true;
    }

    public async Task<UsuarioDto?> CambiarRecibirAlertasAsync(int id, bool recibirAlertas, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == id && u.Activo, ct);
        if (usuario is null)
            return null;
        usuario.RecibirAlertas = recibirAlertas;
        await db.SaveChangesAsync(ct);
        return ADto(usuario);
    }

    public async Task<IReadOnlyList<string>> ObtenerCorreosParaAlertasAsync(CancellationToken ct = default) =>
        await db.Usuarios.AsNoTracking()
            .Where(u => u.Activo && u.EmailVerificado && u.RecibirAlertas)
            .Select(u => u.Email)
            .ToListAsync(ct);

    public async Task AsegurarAdminAsync(string email, string nombre, string password, CancellationToken ct = default)
    {
        var correo = Normalizar(email);
        if (await db.Usuarios.AnyAsync(u => u.Email == correo, ct))
            return; // ya existe: no se toca su contraseña
        db.Usuarios.Add(new Usuario
        {
            Nombre = nombre,
            Email = correo,
            PasswordHash = ContrasenaHasher.Hashear(password),
            Rol = Roles.Admin
        });
        await db.SaveChangesAsync(ct);
    }

    public async Task<UsuarioDto> CambiarContrasenaAsync(int id, string actual, string nueva, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == id && u.Activo, ct)
            ?? throw new ContrasenaIncorrectaException("No se encontró tu cuenta.");
        if (!ContrasenaHasher.Verificar(actual, usuario.PasswordHash))
            throw new ContrasenaIncorrectaException("La contraseña actual no es correcta.");
        if (actual == nueva)
            throw new ContrasenaIncorrectaException("La contraseña nueva debe ser distinta de la actual.");

        usuario.PasswordHash = ContrasenaHasher.Hashear(nueva);
        usuario.SelloSeguridad = Usuario.NuevoSello();
        await db.SaveChangesAsync(ct);
        sesiones?.Invalidar(id);
        return ADto(usuario);
    }

    private Task<bool> HayOtroAdminActivoAsync(int excepto, CancellationToken ct) =>
        db.Usuarios.AnyAsync(u => u.Id != excepto && u.Rol == Roles.Admin && u.Activo, ct);

    internal static string Normalizar(string email) => email.Trim().ToLowerInvariant();

    internal static UsuarioDto ADto(Usuario u) => new()
    {
        Id = u.Id,
        Nombre = u.Nombre,
        Email = u.Email,
        Rol = u.Rol,
        Activo = u.Activo,
        RecibirAlertas = u.RecibirAlertas,
        EmailVerificado = u.EmailVerificado,
        CreadoEn = DateTime.SpecifyKind(u.CreadoEn, DateTimeKind.Utc),
        SelloSeguridad = u.SelloSeguridad
    };
}
