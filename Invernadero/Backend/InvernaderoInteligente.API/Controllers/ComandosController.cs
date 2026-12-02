using Microsoft.AspNetCore.Authorization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Control remoto de la Raspberry desde la app: la API llama al método directo del dispositivo
/// rpi-invernadero-01 por IoT Hub y devuelve lo que contestó la Raspberry.
/// </summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class ComandosController(IComandosDispositivo comandos) : ControllerBase
{
    /// <summary>¿El servidor tiene configurada la llave de IoT Hub?</summary>
    [AllowAnonymous]
    [HttpGet("estado")]
    public ActionResult<object> Estado() => Ok(new { configurado = comandos.Configurado });

    /// <summary>Envía un comando: regar, detener_riego, ventilador, lampara, modo_auto, paro_emergencia, estado o umbral.</summary>
    [HttpPost]
    [ProducesResponseType(typeof(ResultadoComandoDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<ResultadoComandoDto>> Post(ComandoDto comando, CancellationToken ct) =>
        Ok(await comandos.EnviarAsync(comando, ct));
}
