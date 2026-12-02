using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;
using Microsoft.AspNetCore.Authorization;

namespace InvernaderoInteligente.API.Seguridad;

/// <summary>
/// Matriz de permisos de la API (políticas de autorización):
/// <list type="bullet">
/// <item><b>visitante</b>: ver lecturas, riegos, alertas, predicción, diagnósticos e historial; identificar
/// plantas con foto; ver viveros; comando <c>estado</c>.</item>
/// <item><b>operador</b>: lo de visitante + todos los comandos, voz y registrar mediciones.</item>
/// <item><b>admin</b>: todo + gestión de usuarios y /api/Salud.</item>
/// </list>
/// <c>[Authorize]</c> sin política usa la política por defecto: sesión con uno de los tres roles.
/// </summary>
public static class Politicas
{
    /// <summary>Ver datos: cualquiera de los tres roles (es la política por defecto).</summary>
    public const string Lectura = "Lectura";

    /// <summary>Controlar el invernadero (comandos que cambian algo, voz, mediciones): operador o admin.</summary>
    public const string Operador = "Operador";

    /// <summary>Gestión de usuarios y salud detallada: solo admin.</summary>
    public const string Admin = "Admin";

    /// <summary>Por recurso (el <see cref="ComandoDto"/>): "estado" lo manda cualquiera; lo demás, operador o admin.</summary>
    public const string EnviarComando = "EnviarComando";

    /// <summary>Comandos que solo consultan y no cambian nada en la Raspberry.</summary>
    public static readonly IReadOnlySet<string> ComandosDeLectura = new HashSet<string>(StringComparer.Ordinal) { "estado" };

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
            o.AddPolicy(Lectura, lectura);
            o.AddPolicy(Operador, p => p.RequireAuthenticatedUser().RequireRole(Roles.Admin, Roles.Operador));
            o.AddPolicy(Admin, p => p.RequireAuthenticatedUser().RequireRole(Roles.Admin));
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
        var permitidos = Politicas.ComandosDeLectura.Contains(comando.Accion)
            ? Roles.Todos
            : [Roles.Admin, Roles.Operador];
        if (permitidos.Any(context.User.IsInRole))
            context.Succeed(requirement);
        return Task.CompletedTask;
    }
}
