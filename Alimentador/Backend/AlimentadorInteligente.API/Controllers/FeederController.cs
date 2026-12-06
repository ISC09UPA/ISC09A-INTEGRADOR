using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using AlimentadorInteligente.Application;
using AlimentadorInteligente.Domain;

namespace AlimentadorInteligente.API.Controllers;

[Authorize]
[Route("api")]
public class FeederController(IAzureServices azure, RecognitionProcessor recognition) : ApiControllerBase
{
    [HttpGet("services")]
    public object Services() => new { configured = azure.ConfigurationStatus(), note = "Valores presentes; no comprueba conectividad." };

    [HttpPost("detections")]
    [EnableRateLimiting("recognition")]
    [RequestSizeLimit(17 * 1024 * 1024)]
    public async Task<IActionResult> Detect([FromForm] List<IFormFile> images, CancellationToken ct)
    {
        var record = await recognition.Run(images, UserId, null, ct);
        return Created($"/api/detections/{record.Id}", record);
    }

    [HttpGet("detections")]
    public Task<List<Recognition>> History(CancellationToken ct) => azure.History(UserId, ct);

    [HttpGet("detections/{id:guid}")]
    public async Task<IActionResult> Detection(Guid id, CancellationToken ct) =>
        await azure.Find(id, UserId, ct) is { } record ? Ok(record) : NotFound(new { error = "No existe esa detección." });

    [HttpGet("detections/{id:guid}/images/{index:int}")]
    public async Task<IActionResult> Image(Guid id, int index, CancellationToken ct, [FromQuery] bool dataUri = false)
    {
        var bytes = await azure.Image(id, index, UserId, ct);
        var contentType = bytes[0] == 0x89 ? "image/png" : "image/jpeg";
        return dataUri ? Ok(new { data_uri = $"data:{contentType};base64,{Convert.ToBase64String(bytes)}" }) : File(bytes, contentType);
    }

    // Impide que una integración vieja mande órdenes con otro formato.
    [HttpPost("feed-commands")]
    public IActionResult Feed() => StatusCode(410, new { error = "Usa POST /api/pets/{id}/feedings para Servir ahora." });

    [HttpGet("feeder/map")]
    public async Task<IActionResult> Map(CancellationToken ct, [FromQuery] bool dataUri = false)
    {
        var bytes = await azure.Map(ct);
        return dataUri ? Ok(new { data_uri = "data:image/png;base64," + Convert.ToBase64String(bytes), label = "UPA: referencia aproximada de pruebas" }) : File(bytes, "image/png");
    }

    [HttpPost("detections/{id:guid}/email")]
    public async Task<IActionResult> Email(Guid id, CancellationToken ct)
    {
        var record = await azure.Find(id, UserId, ct) ?? throw new ServiceProblem(404, "No existe esa detección.");
        return Accepted(value: new { operation_id = await azure.Email(record, ct), status = "accepted", message = "Reporte solicitado; Azure confirma la entrega por separado." });
    }
}
