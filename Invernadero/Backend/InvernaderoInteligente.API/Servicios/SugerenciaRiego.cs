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

    /// <summary>Diagnósticos que se revisan para encontrar los 2 últimos de la cámara (entre ellos hay fotos del teléfono).</summary>
    private const int Revisar = 50;

    public async Task<RiegoSugeridoDto?> ObtenerAsync(CancellationToken ct = default)
    {
        var ultimos = (await diagnosticos.ObtenerAsync(new FiltroDiagnosticosDto { Limite = Revisar }, ct))
            .Where(d => d.Origen == OrigenCamara)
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
