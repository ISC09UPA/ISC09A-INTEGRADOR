using InvernaderoInteligente.API.Seguridad;
using Microsoft.AspNetCore.Authorization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Control remoto de la Raspberry desde la app: la API llama al método directo del dispositivo
/// rpi-invernadero-01 por IoT Hub y devuelve lo que contestó la Raspberry.
/// "estado" lo puede pedir cualquier rol; los demás comandos, solo operador y admin (política EnviarComando).
/// </summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class ComandosController(IComandosDispositivo comandos, IAuthorizationService autorizacion) : ControllerBase
{
    /// <summary>¿El servidor tiene configurada la llave de IoT Hub?</summary>
    [AllowAnonymous]
    [HttpGet("estado")]
    public ActionResult<object> Estado() => Ok(new { configurado = comandos.Configurado });

    /// <summary>Envía un comando: regar, detener_riego, ventilador, lampara, modo_auto, paro_emergencia, estado o umbral.</summary>
    [HttpPost]
    [ProducesResponseType(typeof(ResultadoComandoDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    public async Task<ActionResult<ResultadoComandoDto>> Post(ComandoDto comando, CancellationToken ct)
    {
        if (!(await autorizacion.AuthorizeAsync(User, comando, Politicas.EnviarComando)).Succeeded)
            return Forbid();
        return Ok(await comandos.EnviarAsync(comando, ct));
    }
}
