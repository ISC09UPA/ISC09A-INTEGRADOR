using System.Globalization;
using System.Text;

namespace InvernaderoInteligente.Application.Services;

/// <param name="Especie">Nombre como lo da Custom Vision (p. ej. "Burrito").</param>
/// <param name="HumedadIdealBaja">Rango de humedad del sustrato de la ficha (Frontend/mobile/services/catalogoEspecies.ts).</param>
/// <param name="HumedadMinima">Riega cuando la humedad baja de esto.</param>
/// <param name="HumedadObjetivo">Deja de regar al llegar a esto.</param>
public sealed record RiegoSugeridoDto(
    string Especie, int HumedadIdealBaja, int HumedadIdealAlta, int HumedadMinima, int HumedadObjetivo);

/// <summary>
/// Riego sugerido por especie a partir del rango de humedad de su ficha: empieza a regar 5 puntos arriba del límite
/// bajo (para no llegar a él) y deja de regar en el límite alto. Burrito (10–30 %) → 15 % → 30 %.
/// Los rangos son los de catalogoEspecies.ts de la app (una prueba revisa que no se desfasen).
/// </summary>
public static class RiegoPorEspecie
{
    public const int MargenSobreLaBaja = 5;

    /// <summary>Etiqueta de Custom Vision → rango de humedad del sustrato (%), igual que la ficha de la app.</summary>
    public static readonly IReadOnlyDictionary<string, (int Baja, int Alta)> Rangos = new Dictionary<string, (int, int)>
    {
        ["Lavanda"] = (20, 40),
        ["Lechuga"] = (60, 80),
        ["Helecho"] = (60, 80),
        ["Sedum dorado"] = (10, 30),
        ["Purpurina"] = (30, 50),
        ["Sedum de Palmer"] = (10, 30),
        ["Peperomia"] = (30, 50),
        ["Calabacita"] = (60, 75),
        ["Acalifa"] = (50, 70),
        ["Clavel de moro"] = (40, 60),
        ["Matali"] = (40, 60),
        ["Nandina"] = (40, 60),
        ["Trébol blanco"] = (50, 70),
        ["Cheflera"] = (40, 60),
        ["Pasto de fuente"] = (30, 50),
        ["Calabaza de Castilla"] = (60, 75),
        ["Burrito"] = (10, 30),
        ["Casuarina"] = (30, 50),
        ["Calabaza grande"] = (60, 75),
        ["Maguey morado"] = (30, 50),
        ["Vara de San José"] = (40, 60),
        ["Caléndula"] = (40, 60),
        ["Anturio"] = (50, 70),
        ["Cempasuchil"] = (40, 60),
        ["Arbol paraguas"] = (40, 60),
        ["Piracanto"] = (30, 50),
        ["Planta cebra"] = (60, 75),
        ["Zamioculca"] = (20, 40),
    };

    private static readonly Dictionary<string, (string Nombre, int Baja, int Alta)> PorClave =
        Rangos.ToDictionary(r => Normalizar(r.Key), r => (r.Key, r.Value.Baja, r.Value.Alta));

    /// <summary>Sin mayúsculas, acentos ni espacios repetidos (igual que normalizarEspecie de la app).</summary>
    public static string Normalizar(string texto)
    {
        var sinAcentos = new StringBuilder();
        foreach (var c in texto.Normalize(NormalizationForm.FormD))
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)
                sinAcentos.Append(c);
        return string.Join(' ', sinAcentos.ToString().ToLowerInvariant()
            .Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
    }

    /// <summary>null si la especie no está en el catálogo.</summary>
    public static RiegoSugeridoDto? Sugerir(string? especie)
    {
        if (string.IsNullOrWhiteSpace(especie) || !PorClave.TryGetValue(Normalizar(especie), out var r))
            return null;
        return new RiegoSugeridoDto(r.Nombre, r.Baja, r.Alta, r.Baja + MargenSobreLaBaja, r.Alta);
    }
}
