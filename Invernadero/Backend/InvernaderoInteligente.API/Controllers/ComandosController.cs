using InvernaderoInteligente.API.Servicios;
using InvernaderoInteligente.Domain.Entities;
using Microsoft.AspNetCore.Authorization;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Application.Services;
using Microsoft.AspNetCore.Mvc;

namespace InvernaderoInteligente.API.Controllers;

/// <summary>
/// Control remoto de la Raspberry desde la app: la API llama al método directo del dispositivo
/// rpi-invernadero-01 por IoT Hub y devuelve lo que contestó la Raspberry.
/// Permisos por rol, paro de emergencia, límite de riegos y bitácora: ver EjecutorComandos y Seguridad/Politicas.cs.
/// </summary>
[ApiController]
[Authorize]
[Route("api/[controller]")]
public class ComandosController(IComandosDispositivo comandos, EjecutorComandos ejecutor, SugerenciaRiego sugerencia) : ControllerBase
{
    /// <summary>¿El servidor tiene configurada la llave de IoT Hub?</summary>
    [AllowAnonymous]
    [HttpGet("estado")]
    public ActionResult<object> Estado() => Ok(new { configurado = comandos.Configurado });

    /// <summary>Riegos manuales de hoy (día de México): máximo, hechos y cuántos quedan. Cualquier rol.</summary>
    [HttpGet("riegos-manuales-hoy")]
    [ProducesResponseType(typeof(RiegosManualesHoyDto), StatusCodes.Status200OK)]
    public async Task<ActionResult<RiegosManualesHoyDto>> RiegosManualesHoy(CancellationToken ct) =>
        Ok(await ejecutor.RiegosManualesHoyAsync(ct));

    /// <summary>
    /// Riego sugerido para la especie que detectó la cámara (últimos 2 diagnósticos de la cámara, misma especie,
    /// confianza ≥ 70 %). 204 si no hay sugerencia. Cualquier rol; aplicarlo es el comando "umbral".
    /// </summary>
    [HttpGet("riego-sugerido")]
    [ProducesResponseType(typeof(RiegoSugeridoDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    public async Task<ActionResult<RiegoSugeridoDto>> RiegoSugerido(CancellationToken ct) =>
        await sugerencia.ObtenerAsync(ct) is { } sugerido ? Ok(sugerido) : NoContent();

    /// <summary>Envía un comando a la Raspberry: "estado" cualquier rol; los demás, operador o admin.</summary>
    [HttpPost]
    [ProducesResponseType(typeof(ResultadoComandoDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    [ProducesResponseType(StatusCodes.Status503ServiceUnavailable)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    [ProducesResponseType(StatusCodes.Status429TooManyRequests)]
    public async Task<ActionResult<ResultadoComandoDto>> Post(ComandoDto comando, CancellationToken ct) =>
        Ok(await ejecutor.EjecutarAsync(comando, User, OrigenesComando.App, ct));
}
