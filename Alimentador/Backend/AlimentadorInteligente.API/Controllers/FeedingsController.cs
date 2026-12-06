using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using AlimentadorInteligente.Application.Interfaces;

namespace AlimentadorInteligente.API.Controllers;

[Authorize]
[Route("api/pets/{petId:int}")]
public class FeedingsController(IFeedingService feedings) : ApiControllerBase
{
    // GET api/pets/5/feedings?source=auto|manual&limit=20&offset=0  (historial de ciclos)
    [HttpGet("feedings")]
    public async Task<IActionResult> History(int petId, [FromQuery] string? source, [FromQuery] int limit = 20, [FromQuery] int offset = 0)
        => Ok(await feedings.GetHistoryAsync(UserId, petId, source, limit, offset));

    // POST api/pets/5/feedings  ("Servir ahora": manda ALIMENTAR a la Raspberry por Service Bus)
    [HttpPost("feedings")]
    public async Task<IActionResult> Feed(int petId)
        => StatusCode(StatusCodes.Status202Accepted, await feedings.RequestManualFeedAsync(UserId, petId));

    // GET api/pets/5/stats  (estadísticas: solo ciclos DISPENSADO)
    [HttpGet("stats")]
    public async Task<IActionResult> Stats(int petId) => Ok(await feedings.GetStatsAsync(UserId, petId));
}
