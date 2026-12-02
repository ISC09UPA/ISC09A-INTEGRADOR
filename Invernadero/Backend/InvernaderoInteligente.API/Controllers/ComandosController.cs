using InvernaderoInteligente.API.Servicios;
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

    /// <summary>
    /// Envía un comando a la Raspberry. Cualquier usuario: estado, detener_riego, paro_emergencia.
    /// Solo admin: regar, ventilador, lampara, modo_auto, umbral y ajustes.
    /// </summary>
    [HttpPost]
    [ProducesResponseType(typeof(ResultadoComandoDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<ResultadoComandoDto>> Post(ComandoDto comando, CancellationToken ct)
    {
        if (!PermisosComandos.PuedeEnviar(User, comando.Accion))
            return Problem(statusCode: StatusCodes.Status403Forbidden, title: PermisosComandos.MensajeSinPermiso);
        return Ok(await comandos.EnviarAsync(comando, ct));
    }
}
