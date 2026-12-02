using System.Security.Claims;

namespace InvernaderoInteligente.API.Servicios;

/// <summary>
/// Quién puede mandar cada comando a la Raspberry. Cualquier usuario con sesión puede consultar el
/// estado y APAGAR (detener el riego, paro de emergencia): ante un problema nadie debe quedarse sin
/// poder pararlo. Encender cosas o cambiar umbrales es solo para admin.
/// </summary>
public static class PermisosComandos
{
    public static readonly IReadOnlySet<string> ParaTodos =
        new HashSet<string>(StringComparer.Ordinal) { "estado", "detener_riego", "paro_emergencia" };

    public const string MensajeSinPermiso =
        "Solo un admin puede encender equipos o cambiar umbrales. Puedes consultar el estado, detener el riego o hacer paro de emergencia.";

    public static bool PuedeEnviar(ClaimsPrincipal usuario, string accion) =>
        ParaTodos.Contains(accion) || usuario.IsInRole("admin");
}
