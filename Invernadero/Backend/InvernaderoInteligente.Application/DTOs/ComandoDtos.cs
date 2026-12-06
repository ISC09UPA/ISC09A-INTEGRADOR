using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>
/// Comando para la Raspberry (método directo de IoT Hub). Acciones:
/// regar (VolumenMl opcional), detener_riego, ventilador y lampara (Encender: true/false/null = automático),
/// modo_auto (Activo), paro_emergencia, estado, umbral (HumedadMinima y HumedadObjetivo opcional),
/// ventilador_umbral (EncenderC, ApagarC), lampara_umbral (EncenderLux, ApagarLux) y tomar_foto.
/// Los rangos son los mismos que valida la Raspberry (Embebidos/ajustes.py).
/// </summary>
public class ComandoDto : IValidatableObject
{
    public const double VentiladorMargenC = 1;
    public const double LamparaMargenLux = 50;

    /// <summary>La humedad objetivo queda al menos 10 puntos arriba de la mínima y como máximo en 90 (Embebidos/ajustes.py).</summary>
    public const double MargenObjetivo = 10;
    public const double ObjetivoMaximo = 90;

    /// <summary>Riego manual: límites (Embebidos/config.py) y lo que mandan el botón "Regar 180 mL" y la voz.</summary>
    public const int RiegoManualMlMin = 20;
    public const int RiegoManualMlMax = 600;
    public const int RiegoManualMlDefecto = 180;

    [Required]
    [RegularExpression("^(regar|detener_riego|ventilador|lampara|modo_auto|paro_emergencia|estado|umbral|ventilador_umbral|lampara_umbral|tomar_foto)$",
        ErrorMessage = "Accion debe ser regar, detener_riego, ventilador, lampara, modo_auto, paro_emergencia, estado, umbral, ventilador_umbral, lampara_umbral o tomar_foto.")]
    public string Accion { get; set; } = string.Empty;

    /// <summary>
    /// Para "ventilador" y "lampara": true enciende, false apaga, null vuelve a automático
    /// (ventilador por temperatura; lámpara por luz con el BH1750, o apagada si no hay sensor).
    /// </summary>
    public bool? Encender { get; set; }

    /// <summary>Solo para "modo_auto": true activa el riego automático, false lo pausa.</summary>
    public bool? Activo { get; set; }

    /// <summary>
    /// Solo para "umbral": nueva humedad mínima (%) para empezar a regar (riego adaptativo,
    /// normalmente el umbral sugerido por el modelo).
    /// </summary>
    [Range(5, 90)]
    public double? HumedadMinima { get; set; }

    /// <summary>
    /// Solo para "umbral", opcional: humedad (%) a la que deja de regar (riego por especie, p. ej. Burrito 30).
    /// Sin valor, la Raspberry usa el de siempre (máx(60, mínima + 10)).
    /// </summary>
    [Range(15, ObjetivoMaximo, ErrorMessage = "La humedad objetivo debe estar entre 15 y 90 %.")]
    public double? HumedadObjetivo { get; set; }

    /// <summary>
    /// Solo para "regar": mL a entregar. La Raspberry apaga la bomba cuando el caudalímetro
    /// cuenta esa cantidad (o al tiempo máximo). Sin valor, es un pulso de riego normal.
    /// Mismos límites que Embebidos/config.py (RIEGO_MANUAL_ML_MIN / _MAX).
    /// </summary>
    [Range(RiegoManualMlMin, RiegoManualMlMax, ErrorMessage = "El riego manual debe ser de 20 a 600 mL.")]
    public int? VolumenMl { get; set; }

    /// <summary>Solo para "ventilador_umbral": °C a la que enciende en automático.</summary>
    [Range(15, 45, ErrorMessage = "El ventilador debe encender entre 15 y 45 °C.")]
    public double? EncenderC { get; set; }

    /// <summary>Solo para "ventilador_umbral": °C a la que apaga (al menos 1 °C abajo de EncenderC).</summary>
    [Range(10, 44, ErrorMessage = "El ventilador debe apagar entre 10 y 44 °C.")]
    public double? ApagarC { get; set; }

    /// <summary>Solo para "lampara_umbral": con menos lux que esto la lámpara enciende en automático.</summary>
    [Range(0, 20000, ErrorMessage = "La lámpara debe encender entre 0 y 20000 lux.")]
    public double? EncenderLux { get; set; }

    /// <summary>Solo para "lampara_umbral": con más lux que esto la lámpara apaga (al menos 50 arriba de EncenderLux).</summary>
    [Range(10, 50000, ErrorMessage = "La lámpara debe apagar entre 10 y 50000 lux.")]
    public double? ApagarLux { get; set; }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        switch (Accion)
        {
            case "umbral" when HumedadMinima is null:
                yield return new ValidationResult("Falta HumedadMinima.", [nameof(HumedadMinima)]);
                break;
            case "umbral" when HumedadObjetivo < HumedadMinima + MargenObjetivo:
                yield return new ValidationResult(
                    "La humedad objetivo debe estar al menos 10 puntos arriba de la mínima.", [nameof(HumedadObjetivo)]);
                break;
            case "ventilador_umbral" when EncenderC is null || ApagarC is null:
                yield return new ValidationResult("Faltan EncenderC y ApagarC.", [nameof(EncenderC), nameof(ApagarC)]);
                break;
            case "ventilador_umbral" when ApagarC > EncenderC - VentiladorMargenC:
                yield return new ValidationResult(
                    $"La temperatura de apagado debe ser al menos {VentiladorMargenC} °C menor que la de encendido.",
                    [nameof(ApagarC)]);
                break;
            case "lampara_umbral" when EncenderLux is null || ApagarLux is null:
                yield return new ValidationResult("Faltan EncenderLux y ApagarLux.", [nameof(EncenderLux), nameof(ApagarLux)]);
                break;
            case "lampara_umbral" when ApagarLux < EncenderLux + LamparaMargenLux:
                yield return new ValidationResult(
                    $"La luz de apagado debe ser al menos {LamparaMargenLux} lux mayor que la de encendido.",
                    [nameof(ApagarLux)]);
                break;
        }
    }
}

/// <summary>Lo que contestó la Raspberry.</summary>
public class ResultadoComandoDto
{
    public string Accion { get; set; } = string.Empty;

    /// <summary>Código que devolvió la Raspberry (200 = OK).</summary>
    public int Status { get; set; }

    /// <summary>JSON que mandó la Raspberry (ok, mensaje y, para "estado", las lecturas actuales).</summary>
    public JsonElement? Respuesta { get; set; }
}
