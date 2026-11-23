using System.ComponentModel.DataAnnotations;
using System.Text.Json;

namespace InvernaderoInteligente.Application.DTOs;

/// <summary>
/// Comando para la Raspberry (método directo de IoT Hub). Acciones:
/// regar, detener_riego, ventilador (Encender: true/false/null = automático),
/// modo_auto (Activo), paro_emergencia, estado.
/// </summary>
public class ComandoDto
{
    [Required]
    [RegularExpression("^(regar|detener_riego|ventilador|modo_auto|paro_emergencia|estado)$",
        ErrorMessage = "Accion debe ser regar, detener_riego, ventilador, modo_auto, paro_emergencia o estado.")]
    public string Accion { get; set; } = string.Empty;

    /// <summary>Solo para "ventilador": true enciende, false apaga, null vuelve a automático.</summary>
    public bool? Encender { get; set; }

    /// <summary>Solo para "modo_auto": true activa el riego automático, false lo pausa.</summary>
    public bool? Activo { get; set; }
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
