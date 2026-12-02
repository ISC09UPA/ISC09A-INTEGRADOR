using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>
/// Comando para la Raspberry (método directo de IoT Hub). Acciones:
/// regar, detener_riego, ventilador y lampara (Encender: true/false/null = automático),
/// modo_auto (Activo), paro_emergencia, estado, umbral (HumedadMinima).
/// </summary>
public class ComandoDto
{
    [Required]
    [RegularExpression("^(regar|detener_riego|ventilador|lampara|modo_auto|paro_emergencia|estado|umbral)$",
        ErrorMessage = "Accion debe ser regar, detener_riego, ventilador, lampara, modo_auto, paro_emergencia, estado o umbral.")]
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
    /// Solo para "regar": mL a entregar. La Raspberry apaga la bomba cuando el caudalímetro
    /// cuenta esa cantidad (o al tiempo máximo). Sin valor, es un pulso de riego normal.
    /// Mismos límites que Embebidos/config.py (RIEGO_MANUAL_ML_MIN / _MAX).
    /// </summary>
    [Range(20, 600)]
    public int? VolumenMl { get; set; }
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
