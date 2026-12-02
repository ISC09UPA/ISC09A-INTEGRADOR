using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Infrastructure.Services;

public sealed class UsuarioService(InvernaderoDbContext db) : IUsuarioService
{
    // Hash de relleno: si el correo no existe se calcula igual un PBKDF2 (mismo tiempo de respuesta)
    private static readonly string HashRelleno = ContrasenaHasher.Hashear(Guid.NewGuid().ToString());

    public async Task<UsuarioDto?> ValidarAsync(string email, string password, CancellationToken ct = default)
    {
        var correo = Normalizar(email);
        var usuario = await db.Usuarios.AsNoTracking().FirstOrDefaultAsync(u => u.Email == correo, ct);
        var valida = ContrasenaHasher.Verificar(password, usuario?.PasswordHash ?? HashRelleno);
        return usuario is { Activo: true } && valida ? ADto(usuario) : null;
    }

    public async Task<UsuarioDto?> ObtenerAsync(int id, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.AsNoTracking().FirstOrDefaultAsync(u => u.Id == id, ct);
        return usuario is null ? null : ADto(usuario);
    }

    public async Task<IReadOnlyList<UsuarioDto>> ListarAsync(CancellationToken ct = default) =>
        (await db.Usuarios.AsNoTracking().OrderBy(u => u.Nombre).ToListAsync(ct)).Select(ADto).ToList();

    public Task<UsuarioDto> CrearAsync(CrearUsuarioDto dto, CancellationToken ct = default) =>
        AgregarAsync(dto.Nombre, dto.Email, dto.Password, dto.Rol,
            correo => $"Ya existe un usuario con el correo {correo}.", ct);

    public Task<UsuarioDto> RegistrarAsync(RegistroDto dto, CancellationToken ct = default) =>
        AgregarAsync(dto.Nombre, dto.Email, dto.Password, "operador",
            _ => "Ese correo ya está registrado. Inicia sesión o usa otro correo.", ct);

    private async Task<UsuarioDto> AgregarAsync(
        string nombre, string email, string password, string rol, Func<string, string> mensajeDuplicado, CancellationToken ct)
    {
        var correo = Normalizar(email);
        if (await db.Usuarios.AnyAsync(u => u.Email == correo, ct))
            throw new RegistroDuplicadoException(mensajeDuplicado(correo));

        var usuario = new Usuario
        {
            Nombre = nombre.Trim(),
            Email = correo,
            PasswordHash = ContrasenaHasher.Hashear(password),
            Rol = rol,
            Activo = true,
            RecibirAlertas = true
        };
        db.Usuarios.Add(usuario);
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException ex) when (ErroresBd.EsDuplicado(ex))
        {
            // Dos altas simultáneas con el mismo correo: el índice único decide
            throw new RegistroDuplicadoException(mensajeDuplicado(correo));
        }
        return ADto(usuario);
    }

    public async Task<UsuarioDto?> ActualizarAsync(int id, ActualizarUsuarioDto dto, int idSolicitante, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == id, ct);
        if (usuario is null)
            return null;

        var pierdeAdmin = usuario.Rol == "admin" && (dto.Rol == "operador" || dto.Activo == false);
        if (pierdeAdmin && id == idSolicitante)
            throw new OperacionNoPermitidaException("No puedes quitarte el rol de admin ni desactivar tu propia cuenta.");
        if (pierdeAdmin && !await HayOtroAdminActivoAsync(id, ct))
            throw new OperacionNoPermitidaException("Debe quedar al menos un admin activo.");

        if (dto.Nombre is not null) usuario.Nombre = dto.Nombre.Trim();
        if (dto.Rol is not null) usuario.Rol = dto.Rol;
        if (dto.Activo is not null) usuario.Activo = dto.Activo.Value;
        if (dto.Password is not null) usuario.PasswordHash = ContrasenaHasher.Hashear(dto.Password);
        await db.SaveChangesAsync(ct);
        return ADto(usuario);
    }

    public async Task<bool> EliminarAsync(int id, int idSolicitante, CancellationToken ct = default)
    {
        var usuario = await db.Usuarios.FirstOrDefaultAsync(u => u.Id == id, ct);
        if (usuario is null)
            return false;
        if (id == idSolicitante)
            throw new OperacionNoPermitidaException("No puedes eliminar tu propia cuenta.");
        if (usuario.Rol == "admin" && !await HayOtroAdminActivoAsync(id, ct))
            throw new OperacionNoPermitidaException("Debe quedar al menos un admin activo.");

        db.Usuarios.Remove(usuario);
        await db.SaveChangesAsync(ct);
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
            .Where(u => u.Activo && u.RecibirAlertas)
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
            Rol = "admin"
        });
        await db.SaveChangesAsync(ct);
    }

    private Task<bool> HayOtroAdminActivoAsync(int excepto, CancellationToken ct) =>
        db.Usuarios.AnyAsync(u => u.Id != excepto && u.Rol == "admin" && u.Activo, ct);

    private static string Normalizar(string email) => email.Trim().ToLowerInvariant();

    private static UsuarioDto ADto(Usuario u) => new()
    {
        Id = u.Id,
        Nombre = u.Nombre,
        Email = u.Email,
        Rol = u.Rol,
        Activo = u.Activo,
        RecibirAlertas = u.RecibirAlertas,
        CreadoEn = DateTime.SpecifyKind(u.CreadoEn, DateTimeKind.Utc)
    };
}
