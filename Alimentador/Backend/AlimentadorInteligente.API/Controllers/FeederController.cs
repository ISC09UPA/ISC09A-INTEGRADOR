using Microsoft.AspNetCore.Mvc;
using AlimentadorInteligente.Application;
using AlimentadorInteligente.Domain;

namespace AlimentadorInteligente.API.Controllers;

[ApiController]
[Route("api")]
public class FeederController(IAzureServices azure, IConfiguration config) : ControllerBase
{
    [HttpGet("services")]
    public object Services() => new { configured = azure.ConfigurationStatus(), note = "Configuración presente; no prueba conectividad con Azure." };

    [HttpPost("detections")]
    [RequestSizeLimit(17 * 1024 * 1024)]
    public async Task<IActionResult> Detect([FromForm] List<IFormFile> images, CancellationToken ct)
    {
        if (images.Count != 4) return BadRequest(new { error = "Envía exactamente cuatro imágenes en el campo images." });
        var files = new List<byte[]>();
        foreach (var image in images)
        {
            if (image.Length <= 0 || image.Length > 4 * 1024 * 1024)
                return BadRequest(new { error = "Cada imagen debe pesar entre 1 byte y 4 MB." });
            using var stream = new MemoryStream();
            await image.CopyToAsync(stream, ct);
            var bytes = stream.ToArray();
            var jpeg = bytes.Length >= 3 && bytes[0] == 0xff && bytes[1] == 0xd8 && bytes[2] == 0xff;
            var png = bytes.Length >= 8 && bytes.AsSpan(0, 8).SequenceEqual(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
            if (!jpeg && !png) return BadRequest(new { error = "Usa imágenes JPEG o PNG." });
            files.Add(bytes);
        }
        var predictions = new List<List<Prediction>>();
        foreach (var image in files)
        {
            if (predictions.Count > 0) await Task.Delay(550, ct);
            predictions.Add(await azure.Predict(image, ct));
        }
        var minimum = config.GetValue("Recognition:MinimumConfidence", 0.90);
        var (pet, confidence, matches) = RecognitionRules.Compare(predictions, minimum);
        var id = Guid.NewGuid();
        var record = new Recognition(id, DateTimeOffset.UtcNow, pet, confidence, matches, 4,
            predictions, Enumerable.Range(0, 4).Select(i => $"images/{id:D}/{i}").ToList());
        await azure.Save(record, files, ct);
        return Created($"/api/detections/{id}", record);
    }

    [HttpGet("detections")]
    public Task<List<Recognition>> History(CancellationToken ct) => azure.History(ct);

    [HttpGet("detections/{id:guid}")]
    public async Task<IActionResult> Detection(Guid id, CancellationToken ct) =>
        await azure.Find(id, ct) is { } record ? Ok(record) : NotFound(new { error = "No existe esa detección." });

    [HttpGet("detections/{id:guid}/images/{index:int}")]
    public async Task<IActionResult> Image(Guid id, int index, CancellationToken ct)
    {
        var bytes = await azure.Image(id, index, ct);
        return File(bytes, bytes[0] == 0x89 ? "image/png" : "image/jpeg");
    }

    [HttpPost("feed-commands")]
    public async Task<IActionResult> Feed(FeedRequest request, CancellationToken ct)
    {
        if (request.Id == Guid.Empty || request.Grams is < 1 or > 100)
            return BadRequest(new { error = "Envía id (UUID) y grams entre 1 y 100. Reutiliza el mismo id al reintentar la misma orden." });
        var device = config["Azure:DeviceId"];
        if (string.IsNullOrWhiteSpace(device)) throw new ServiceProblem(503, "Falta configurar Azure__DeviceId.");
        var command = new FeedCommand(request.Id, device, request.Grams, DateTimeOffset.UtcNow);
        await azure.Queue(command, ct);
        return Accepted(value: new { command, status = "queued", message = "Orden enviada a la cola; pendiente de ejecución por el dispositivo." });
    }

    [HttpGet("feeder/map")]
    public async Task<IActionResult> Map(CancellationToken ct) => File(await azure.Map(ct), "image/png");

    [HttpPost("detections/{id:guid}/email")]
    public async Task<IActionResult> Email(Guid id, CancellationToken ct)
    {
        var record = await azure.Find(id, ct) ?? throw new ServiceProblem(404, "No existe esa detección.");
        return Accepted(value: new { operationId = await azure.Email(record, ct), status = "accepted", message = "Envío solicitado; entrega pendiente de Azure." });
    }
}
public record FeedRequest(Guid Id, int Grams);
