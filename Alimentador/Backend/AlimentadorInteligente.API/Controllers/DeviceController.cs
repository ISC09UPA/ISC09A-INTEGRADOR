using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DTOs;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Application.Exceptions;

namespace AlimentadorInteligente.API.Controllers;

// El alimentador (Raspberry) del usuario: vincular, estado, ciclos y avisos del depósito
[Authorize]
[Route("api/device")]
public class DeviceController(IDeviceService devices, IDeviceDao deviceDao, IDeviceCommandSender commands) : ApiControllerBase
{
    // GET api/device  ->  { "device": { ... } }  o  { "device": null }
    [HttpGet]
    public async Task<IActionResult> GetMine() => Ok(await devices.GetMineAsync(UserId));

    // POST api/device  body: { "device_id": "alimentador-01" }  (el DEVICE_ID del .env de la Raspberry)
    [HttpPost]
    public async Task<IActionResult> Link([FromBody] LinkDeviceRequestDto request)
        => Ok(await devices.LinkAsync(UserId, request));

    // DELETE api/device
    [HttpDelete]
    public async Task<IActionResult> Unlink()
    {
        await devices.UnlinkAsync(UserId);
        return Ok(new { ok = true });
    }

    // GET api/device/cycles?limit=20&offset=0  (todos los ciclos, también los que no identificaron mascota)
    [HttpGet("cycles")]
    public async Task<IActionResult> Cycles([FromQuery] int limit = 20, [FromQuery] int offset = 0)
        => Ok(await devices.GetCyclesAsync(UserId, limit, offset));

    // GET api/device/levels?limit=10  (cambios de nivel del depósito)
    [HttpGet("levels")]
    public async Task<IActionResult> Levels([FromQuery] int limit = 10)
        => Ok(await devices.GetLevelChangesAsync(UserId, limit));
    // Identificar desde la app no abre el dispensador.
    [HttpPost("recognize")]
    public async Task<IActionResult> Recognize(CancellationToken ct)
    {
        var device = await deviceDao.GetByUserAsync(UserId) ?? throw AppException.BadRequest("Primero vincula tu alimentador.");
        var commandId = Guid.NewGuid().ToString("N");
        await commands.SendAsync(new DeviceCommandDto(device.Id, "IDENTIFICAR", null, commandId), ct);
        return Accepted(new { comando_id = commandId, message = "Captura solicitada. Actualiza Reconocimiento para ver el resultado; no sirve comida." });
    }
}
