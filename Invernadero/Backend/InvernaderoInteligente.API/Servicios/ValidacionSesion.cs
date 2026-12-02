using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Authentication.JwtBearer;

namespace InvernaderoInteligente.API.Servicios;

/// <summary>
/// En cada petición con token se revisa que la cuenta siga activa y con el mismo rol.
/// Sin esto, desactivar a alguien o quitarle el rol de admin no surtía efecto hasta que
/// su token venciera (12 h). La app, al recibir 401, cierra la sesión.
/// </summary>
public static class ValidacionSesion
{
    public static async Task ValidarAsync(TokenValidatedContext contexto)
    {
        var principal = contexto.Principal;
        var rolDelToken = principal?.FindFirst("role")?.Value;
        if (!int.TryParse(principal?.FindFirst("sub")?.Value, out var id))
        {
            contexto.Fail("Token sin usuario.");
            return;
        }

        var usuarios = contexto.HttpContext.RequestServices.GetRequiredService<IUsuarioService>();
        var usuario = await usuarios.ObtenerAsync(id, contexto.HttpContext.RequestAborted);
        if (usuario is not { Activo: true })
            contexto.Fail("La cuenta fue desactivada o eliminada.");
        else if (!string.Equals(usuario.Rol, rolDelToken, StringComparison.Ordinal))
            contexto.Fail("El rol de la cuenta cambió: hay que volver a iniciar sesión.");
    }
}
