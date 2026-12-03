using System.ComponentModel.DataAnnotations;
using System.Reflection;

namespace InvernaderoInteligente.Application.Seguridad;

/// <summary>Las 1000 contraseñas más usadas (contrasenas-comunes.txt, recurso incrustado).</summary>
public static class ContrasenasComunes
{
    public const string Mensaje = "Esa contraseña es de las más usadas y se adivina fácil. Elige otra.";

    private static readonly Lazy<HashSet<string>> Lista = new(() =>
    {
        using var flujo = Assembly.GetExecutingAssembly().GetManifestResourceStream("contrasenas-comunes.txt")
            ?? throw new InvalidOperationException("Falta el recurso contrasenas-comunes.txt");
        using var lector = new StreamReader(flujo);
        var lista = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        while (lector.ReadLine() is { } linea)
            if (linea.Length > 0 && !linea.StartsWith('#'))
                lista.Add(linea);
        return lista;
    });

    public static int Cantidad => Lista.Value.Count;

    public static bool EsComun(string? contrasena) => contrasena is not null && Lista.Value.Contains(contrasena);

    /// <summary>Débil para el admin inicial: corta (menos de 12) o de la lista.</summary>
    public static bool EsDebilParaAdmin(string? contrasena) =>
        string.IsNullOrEmpty(contrasena) || contrasena.Length < 12 || EsComun(contrasena);
}

/// <summary>Rechaza las contraseñas de la lista de las más usadas (400 con <see cref="ContrasenasComunes.Mensaje"/>).</summary>
[AttributeUsage(AttributeTargets.Property)]
public sealed class ContrasenaNoComunAttribute : ValidationAttribute
{
    public ContrasenaNoComunAttribute() : base(ContrasenasComunes.Mensaje) { }

    public override bool IsValid(object? value) => value is not string s || !ContrasenasComunes.EsComun(s);
}
