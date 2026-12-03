namespace InvernaderoInteligente.Domain.Entities;

/// <summary>
/// Roles de la app (columna Usuarios.Rol, CHECK CK_Usuarios_Rol):
/// visitante = solo ver (lo crea el registro público), operador = ver + controlar el invernadero,
/// admin = todo + gestión de usuarios y /api/Salud.
/// </summary>
public static class Roles
{
    public const string Admin = "admin";
    public const string Operador = "operador";
    public const string Visitante = "visitante";

    public static readonly IReadOnlyList<string> Todos = [Admin, Operador, Visitante];

    /// <summary>Patrón para validar el rol en los DTO.</summary>
    public const string Patron = "^(admin|operador|visitante)$";
}
