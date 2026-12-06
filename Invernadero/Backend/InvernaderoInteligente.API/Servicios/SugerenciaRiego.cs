using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Application.Services;

namespace InvernaderoInteligente.API.Servicios;

/// <summary>
/// Riego según la especie que ve la cámara de la Raspberry: si sus últimos 2 diagnósticos dan la misma especie con
/// confianza ≥ 70 %, sugiere su riego (RiegoPorEspecie). Nunca cambia nada solo: la app pregunta y una persona confirma.
/// </summary>
public sealed class SugerenciaRiego(IDiagnosticoService diagnosticos)
{
    public const string OrigenCamara = "camara";
    public const int DiagnosticosSeguidos = 2;
    public const double ConfianzaMinima = 0.70;

    public async Task<RiegoSugeridoDto?> ObtenerAsync(CancellationToken ct = default)
    {
        // Las fotos del teléfono no cuentan (se filtran en la base, por muchas que haya)
        var filtro = new FiltroDiagnosticosDto { Limite = DiagnosticosSeguidos, Origen = OrigenCamara };
        var ultimos = (await diagnosticos.ObtenerAsync(filtro, ct))
            .OrderByDescending(d => d.FechaHora)
            .ThenByDescending(d => d.Id)
            .Take(DiagnosticosSeguidos)
            .ToList();

        if (ultimos.Count < DiagnosticosSeguidos ||
            ultimos.Any(d => d.ProbabilidadEspecie is not >= ConfianzaMinima || string.IsNullOrWhiteSpace(d.Especie)))
            return null;

        var especie = RiegoPorEspecie.Normalizar(ultimos[0].Especie!);
        return ultimos.All(d => RiegoPorEspecie.Normalizar(d.Especie!) == especie)
            ? RiegoPorEspecie.Sugerir(ultimos[0].Especie)
            : null;
    }

    /// <summary>¿El comando "umbral" trae exactamente el riego sugerido ahora (mínima y objetivo)?</summary>
    public async Task<bool> EsElSugeridoAsync(ComandoDto comando, CancellationToken ct = default) =>
        comando is { Accion: "umbral", HumedadMinima: { } minima, HumedadObjetivo: { } objetivo } &&
        await ObtenerAsync(ct) is { } sugerido &&
        Math.Abs(minima - sugerido.HumedadMinima) < 0.01 &&
        Math.Abs(objetivo - sugerido.HumedadObjetivo) < 0.01;
}
