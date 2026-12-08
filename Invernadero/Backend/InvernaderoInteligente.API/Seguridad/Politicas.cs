using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;
using Microsoft.AspNetCore.Authorization;

namespace InvernaderoInteligente.API.Seguridad;

/// <summary>
/// Matriz de permisos de la API (políticas de autorización):
/// <list type="bullet">
/// <item><b>visitante</b>: ver lecturas, riegos, alertas, predicción, diagnósticos e historial; identificar
/// plantas con foto; ver viveros; comando <c>estado</c>.</item>
/// <item><b>operador</b>: lo de visitante + <c>regar</c>, <c>detener_riego</c>, <c>ventilador</c>, <c>lampara</c>,
/// <c>paro_emergencia</c>, <c>tomar_foto</c> (botón y voz) y registrar mediciones.</item>
/// <item><b>admin</b>: todo + <c>umbral</c>, <c>modo_auto</c> (incluido reanudar después de un paro), los ajustes
/// del riego, gestión de usuarios, bitácora y /api/Salud.</item>
/// </list>
/// <c>[Authorize]</c> sin política usa la política por defecto: sesión con uno de los tres roles.
/// Un comando que no esté en ninguna lista es solo de admin (lo nuevo nace restringido).
/// </summary>
public static class Politicas
{
    /// <summary>Ver datos: cualquiera de los tres roles (es la política por defecto).</summary>
    public const string Lectura = "Lectura";

    /// <summary>Controlar el invernadero (voz, mediciones): operador o admin.</summary>
    public const string Operador = "Operador";

    /// <summary>Gestión de usuarios, bitácora y salud detallada: solo admin.</summary>
    public const string Admin = "Admin";

    /// <summary>Teselas del mapa: solo el token corto de <see cref="TokenTeselas"/> (esquema y alcance propios).</summary>
    public const string Teselas = "Teselas";

    /// <summary>Por recurso (el <see cref="ComandoDto"/>): ver <see cref="RolesPara"/>.</summary>
    public const string EnviarComando = "EnviarComando";

    /// <summary>Comandos que solo consultan y no cambian nada en la Raspberry: cualquier rol.</summary>
    public static readonly IReadOnlySet<string> ComandosDeLectura = new HashSet<string>(StringComparer.Ordinal) { "estado" };

    /// <summary>Control del día a día: operador y admin.</summary>
    public static readonly IReadOnlySet<string> ComandosDeOperador = new HashSet<string>(StringComparer.Ordinal)
    {
        "regar", "detener_riego", "ventilador", "lampara", "paro_emergencia", "tomar_foto"
    };

    /// <summary>Roles que pueden mandar esa acción (umbral, modo_auto, ajustes y cualquier acción nueva: solo admin).</summary>
    public static IReadOnlyList<string> RolesPara(string accion) =>
        ComandosDeLectura.Contains(accion) ? Roles.Todos
        : ComandosDeOperador.Contains(accion) ? [Roles.Admin, Roles.Operador]
        : [Roles.Admin];

    public static IServiceCollection AgregarPoliticas(this IServiceCollection services)
    {
        services.AddSingleton<IAuthorizationHandler, ComandoAutorizacionHandler>();
        return services.AddAuthorization(o =>
        {
            var lectura = new AuthorizationPolicyBuilder()
                .RequireAuthenticatedUser()
                .RequireRole(Roles.Todos)
                .Build();
            o.DefaultPolicy = lectura;
            // Todo endpoint sin [Authorize] ni [AllowAnonymous] también exige sesión: lo público se marca a mano
            // (ver EndpointsPublicosTests, que falla si aparece un endpoint abierto que no está en la lista)
            o.FallbackPolicy = lectura;
            o.AddPolicy(Lectura, lectura);
            o.AddPolicy(Operador, p => p.RequireAuthenticatedUser().RequireRole(Roles.Admin, Roles.Operador));
            o.AddPolicy(Admin, p => p.RequireAuthenticatedUser().RequireRole(Roles.Admin));
            o.AddPolicy(Teselas, p => p
                .AddAuthenticationSchemes(TokenTeselas.Esquema)
                .RequireAuthenticatedUser()
                .RequireClaim(TokenTeselas.ClaimAlcance, TokenTeselas.Alcance));
            o.AddPolicy(EnviarComando, p => p.RequireAuthenticatedUser().AddRequirements(new RequisitoComando()));
        });
    }
}

public sealed class RequisitoComando : IAuthorizationRequirement;

/// <summary>Decide si el usuario puede mandar ese comando a la Raspberry.</summary>
public sealed class ComandoAutorizacionHandler : AuthorizationHandler<RequisitoComando, ComandoDto>
{
    protected override Task HandleRequirementAsync(
        AuthorizationHandlerContext context, RequisitoComando requirement, ComandoDto comando)
    {
        if (Politicas.RolesPara(comando.Accion).Any(context.User.IsInRole))
            context.Succeed(requirement);
        return Task.CompletedTask;
    }
}
