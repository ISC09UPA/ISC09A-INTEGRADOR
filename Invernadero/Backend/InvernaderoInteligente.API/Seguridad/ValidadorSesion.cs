using System.Security.Claims;
using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;

namespace InvernaderoInteligente.API.Seguridad;

/// <summary>
/// Revisa en cada petición con sesión que el usuario siga existiendo, activo y verificado, con el mismo rol y el
/// mismo sello del token. Se guarda Auth__SegundosCacheSesion (60) para no ir a la base en cada petición; cambiar
/// la contraseña, el rol o desactivar/borrar la cuenta borra la entrada al momento (ICacheSesiones).
/// </summary>
public sealed class ValidadorSesion(IMemoryCache cache, IServiceScopeFactory scopes, AuthOpciones opciones) : ICacheSesiones
{
    private sealed record EstadoSesion(bool Activo, bool EmailVerificado, string Rol, string Sello);

    private static string Clave(int id) => $"sesion:{id}";

    public void Invalidar(int usuarioId) => cache.Remove(Clave(usuarioId));

    public async Task<string?> MotivoInvalidaAsync(ClaimsPrincipal usuario, CancellationToken ct = default)
    {
        if (!int.TryParse(usuario.FindFirst("sub")?.Value, out var id))
            return "Token sin usuario.";
        var sello = usuario.FindFirst("sello")?.Value;
        if (string.IsNullOrEmpty(sello))
            return "Token anterior a los sellos de seguridad: inicia sesión de nuevo.";

        var estado = await cache.GetOrCreateAsync(Clave(id), async entrada =>
        {
            entrada.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(Math.Max(1, opciones.SegundosCacheSesion));
            using var scope = scopes.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<InvernaderoDbContext>();
            return await db.Usuarios.AsNoTracking()
                .Where(u => u.Id == id)
                .Select(u => new EstadoSesion(u.Activo, u.EmailVerificado, u.Rol, u.SelloSeguridad))
                .FirstOrDefaultAsync(ct);
        });

        if (estado is null) return "La cuenta ya no existe.";
        if (!estado.Activo) return "La cuenta está desactivada.";
        if (!estado.EmailVerificado) return "El correo no está verificado.";
        if (estado.Rol != usuario.FindFirst("role")?.Value) return "Tu rol cambió: inicia sesión de nuevo.";
        if (estado.Sello != sello) return "La sesión se cerró (cambio de contraseña o de cuenta).";
        return null;
    }
}
