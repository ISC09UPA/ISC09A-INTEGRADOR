using System.Globalization;
using System.Text;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// Diagnóstico de la planta: Custom Vision (especie + estado) + fusión con la humedad de suelo.
/// Regla de fusión (contexto del proyecto, sección 5): si la imagen indica daño por falta de agua
/// y la humedad está bajo el umbral, se confirma y se recomienda regar.
/// </summary>
public sealed class DiagnosticoService(
    IClasificadorImagenes clasificador,
    IDiagnosticoDao dao,
    ILecturaDao lecturas,
    TimeProvider tiempo,
    LecturasOpciones opciones,
    IAlmacenFotos almacen,
    IAlertaService alertas,
    ILogger<DiagnosticoService> logger) : IDiagnosticoService
{
    /// <summary>Mismo valor que HUMEDAD_MINIMA en Embebidos/config.py.</summary>
    public const double HumedadMinima = 35;

    /// <summary>Por debajo de esta probabilidad no se confía en la etiqueta.</summary>
    public const double ConfianzaMinima = 0.5;

    public async Task<DiagnosticoDto> AnalizarAsync(
        byte[] imagen,
        CrearDiagnosticoDto dto,
        CancellationToken ct = default)
    {
        if (!CustomVisionConfigurado)
            throw new ServicioIaNoDisponibleException(
                "Custom Vision no está configurado en el servidor (faltan los ajustes CustomVision__*).");

        var diagnostico = await ClasificarAsync(imagen, dto.InvernaderoId, dto.Origen, ct);
        // La foto del teléfono también se guarda; si Blob falla, el diagnóstico se guarda sin foto
        diagnostico.FotoBlob = await GuardarFotoAsync(imagen, dto.Origen, ct);
        await dao.AgregarAsync(diagnostico, ct);
        return Mapear(diagnostico);
    }

    public async Task<DiagnosticoDto?> AnalizarCamaraAsync(
        byte[] imagen, int? invernaderoId, string fotoBlob, CancellationToken ct = default)
    {
        if (!CustomVisionConfigurado)
            return null;
        var diagnostico = await ClasificarAsync(imagen, invernaderoId, "camara", ct);
        diagnostico.FotoBlob = fotoBlob;
        await dao.AgregarAsync(diagnostico, ct);
        // Solo la cámara avisa (push y correo); las fotos del teléfono no generan alertas
        await alertas.EvaluarDiagnosticoCamaraAsync(diagnostico, ct);
        return Mapear(diagnostico);
    }

    public async Task<ArchivoFoto?> ObtenerImagenAsync(int id, CancellationToken ct = default) =>
        await dao.ObtenerPorIdAsync(id, ct) is { FotoBlob: { } nombre } ? await almacen.LeerAsync(nombre, ct) : null;

    private bool CustomVisionConfigurado => clasificador.EspeciesConfigurado || clasificador.EstadoConfigurado;

    private async Task<string?> GuardarFotoAsync(byte[] imagen, string origen, CancellationToken ct)
    {
        var tipo = NombresFoto.TipoImagen(imagen);
        if (tipo is null)
            return null; // BMP/GIF: se analizan pero no se guardan
        var nombre = NombresFoto.Nuevo(origen == "camara" ? NombresFoto.Camara : NombresFoto.App,
            tiempo.GetUtcNow().UtcDateTime, tipo);
        try
        {
            await almacen.GuardarAsync(nombre, imagen, tipo, ct);
            return nombre;
        }
        catch (AlmacenFotosNoDisponibleException ex)
        {
            logger.LogWarning(ex, "El diagnóstico se guarda sin foto: no se pudo subir a Blob");
            return null;
        }
    }

    private async Task<Diagnostico> ClasificarAsync(byte[] imagen, int? invernaderoId, string origen, CancellationToken ct)
    {
        var especie = await clasificador.ClasificarEspecieAsync(imagen, ct);
        var estado = await clasificador.ClasificarEstadoAsync(imagen, ct);
        var ahora = tiempo.GetUtcNow().UtcDateTime;
        // Solo humedad reciente (Lecturas__MinutosVigencia): una de hace días no dice nada de la planta hoy
        var ultima = await lecturas.ObtenerUltimaAsync("humedad_suelo", invernaderoId, ct);
        var humedad = ultima is not null && ahora - DateTime.SpecifyKind(ultima.FechaHora, DateTimeKind.Utc) <= opciones.Vigencia
            ? ultima.Valor
            : (double?)null;

        var (nivel, recomendacion) = Fusionar(estado, humedad);

        return new Diagnostico
        {
            InvernaderoId = invernaderoId,
            FechaHora = ahora,
            Especie = especie?.Etiqueta,
            ProbabilidadEspecie = especie?.Probabilidad,
            Estado = estado?.Etiqueta,
            ProbabilidadEstado = estado?.Probabilidad,
            HumedadSuelo = humedad,
            Nivel = nivel,
            Recomendacion = recomendacion,
            Origen = origen
        };
    }

    public async Task<IReadOnlyList<DiagnosticoDto>> ObtenerAsync(
        FiltroDiagnosticosDto filtro,
        CancellationToken ct = default) =>
        (await dao.ObtenerAsync(filtro, ct)).Select(Mapear).ToList();

    public async Task<DiagnosticoDto?> ObtenerPorIdAsync(int id, CancellationToken ct = default) =>
        await dao.ObtenerPorIdAsync(id, ct) is { } d ? Mapear(d) : null;

    public async Task<DiagnosticoDto?> ObtenerUltimoAsync(int? invernaderoId, string? origen = null, CancellationToken ct = default) =>
        await dao.ObtenerUltimoAsync(invernaderoId, origen, ct) is { } d ? Mapear(d) : null;

    /// <summary>Combina la etiqueta de estado con la humedad de suelo. Devuelve (nivel, recomendación).</summary>
    public static (string Nivel, string Recomendacion) Fusionar(ResultadoClasificacion? estado, double? humedad)
    {
        var seco = humedad is < HumedadMinima;
        var textoHumedad = humedad.HasValue ? $"{humedad.Value:0.#} %" : "sin dato";

        if (estado is null)
            return seco
                ? ("atencion", $"Humedad de suelo baja ({textoHumedad}). Conviene regar.")
                : ("sin_datos", "Aún no hay modelo de estado de la planta publicado; solo se identificó la especie.");

        if (estado.Probabilidad < ConfianzaMinima)
            return ("sin_datos", "La IA no está segura del estado de la planta. Toma otra foto con mejor luz y más cerca.");

        var etiqueta = estado.Etiqueta.ToLowerInvariant();
        return Normalizar(estado.Etiqueta) switch
        {
            "sana" when seco =>
                ("atencion", $"Planta sana, pero la humedad de suelo está baja ({textoHumedad}). Conviene regar."),
            "sana" =>
                ("ok", "Planta sana. No se requiere ninguna acción."),
            "estres hidrico" or "quemadura solar" when seco =>
                ("critico", $"Confirmado por sensores: {etiqueta} con humedad baja ({textoHumedad}). Regar y dar sombra."),
            "estres hidrico" or "quemadura solar" =>
                ("atencion", $"Posible {etiqueta}, pero la humedad de suelo es adecuada ({textoHumedad}). Revisar la exposición al sol."),
            _ =>
                ("critico", $"Posible {etiqueta}. Aislar la planta y revisar las hojas; no es un problema de riego.")
        };
    }

    /// <summary>La IA dice "sana" con certeza suficiente (cierra el episodio de enfermedad).</summary>
    public static bool EsSana(string? estado, double? probabilidad) =>
        estado is not null && probabilidad >= ConfianzaMinima && Normalizar(estado) == "sana";

    private static string Normalizar(string texto)
    {
        var descompuesto = texto.Trim().ToLowerInvariant().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(descompuesto.Length);
        foreach (var c in descompuesto)
            if (CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)
                sb.Append(c);
        return sb.ToString().Normalize(NormalizationForm.FormC);
    }

    private static DiagnosticoDto Mapear(Diagnostico d) => new()
    {
        Id = d.Id,
        InvernaderoId = d.InvernaderoId,
        FechaHora = DateTime.SpecifyKind(d.FechaHora, DateTimeKind.Utc),
        Especie = d.Especie,
        ProbabilidadEspecie = d.ProbabilidadEspecie,
        Estado = d.Estado,
        ProbabilidadEstado = d.ProbabilidadEstado,
        HumedadSuelo = d.HumedadSuelo,
        Nivel = d.Nivel,
        Recomendacion = d.Recomendacion,
        Origen = d.Origen,
        TieneFoto = d.FotoBlob is not null
    };
}
