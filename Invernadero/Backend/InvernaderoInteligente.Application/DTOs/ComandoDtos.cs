using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>
/// Comando para la Raspberry (método directo de IoT Hub). Acciones:
/// regar, detener_riego, ventilador y lampara (Encender: true/false/null = automático),
/// modo_auto (Activo), paro_emergencia, estado, umbral (HumedadMinima), ajustes (Ajustes).
/// </summary>
public class ComandoDto
{
    [Required]
    [RegularExpression("^(regar|detener_riego|ventilador|lampara|modo_auto|paro_emergencia|estado|umbral|ajustes)$",
        ErrorMessage = "Accion debe ser regar, detener_riego, ventilador, lampara, modo_auto, paro_emergencia, estado, umbral o ajustes.")]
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
    [Range(5d, 90d)]
    public double? HumedadMinima { get; set; }

    /// <summary>
    /// Solo para "regar": mL a entregar. La Raspberry apaga la bomba cuando el caudalímetro
    /// cuenta esa cantidad (o al tiempo máximo). Sin valor, es un pulso de riego normal.
    /// Mismos límites que Embebidos/config.py (RIEGO_MANUAL_ML_MIN / _MAX).
    /// </summary>
    [Range(20, 600)]
    public int? VolumenMl { get; set; }

    /// <summary>
    /// Solo para "ajustes" (pestaña Reglas): umbrales que usa la Raspberry. Solo se mandan los que
    /// traen valor; sin ninguno, la Raspberry contesta los actuales.
    /// </summary>
    public AjustesRaspberryDto? Ajustes { get; set; }
}

/// <summary>Umbrales de las reglas que ejecuta la Raspberry (mismos límites que Embebidos/ajustes.py).</summary>
public class AjustesRaspberryDto : IValidatableObject
{
    [Range(5d, 90d)]
    public double? HumedadMinima { get; set; }

    [Range(10d, 95d)]
    public double? HumedadObjetivo { get; set; }

    [Range(15d, 45d)]
    public double? TemperaturaVentiladorOn { get; set; }

    [Range(10d, 44d)]
    public double? TemperaturaVentiladorOff { get; set; }

    [Range(0d, 50d)]
    public double? NivelMinimo { get; set; }

    /// <summary>Solo los que traen valor, con el nombre que espera la Raspberry.</summary>
    public Dictionary<string, double> ComoPayload()
    {
        var datos = new Dictionary<string, double>();
        if (HumedadMinima is { } hMin) datos["humedadMinima"] = hMin;
        if (HumedadObjetivo is { } hObj) datos["humedadObjetivo"] = hObj;
        if (TemperaturaVentiladorOn is { } tOn) datos["temperaturaVentiladorOn"] = tOn;
        if (TemperaturaVentiladorOff is { } tOff) datos["temperaturaVentiladorOff"] = tOff;
        if (NivelMinimo is { } nivel) datos["nivelMinimo"] = nivel;
        return datos;
    }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        // Cuando llegan los dos se revisan aquí; si llega uno solo, la Raspberry lo compara con su valor actual
        if (TemperaturaVentiladorOn is { } on && TemperaturaVentiladorOff is { } off && off > on - 1)
            yield return new ValidationResult("El ventilador debe apagarse al menos 1 °C abajo de donde se enciende.",
                [nameof(TemperaturaVentiladorOff)]);
        if (HumedadMinima is { } min && HumedadObjetivo is { } obj && obj < min + 5)
            yield return new ValidationResult("La humedad objetivo debe ser al menos 5 puntos mayor que la mínima.",
                [nameof(HumedadObjetivo)]);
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
