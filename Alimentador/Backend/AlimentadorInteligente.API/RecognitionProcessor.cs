using Microsoft.AspNetCore.Http;
using AlimentadorInteligente.Application;
using AlimentadorInteligente.Domain;

namespace AlimentadorInteligente.API;

// La app y la Raspberry usan la misma validación y la misma comparación.
public class RecognitionProcessor(IAzureServices azure, IConfiguration config)
{
    public async Task<Recognition> Run(List<IFormFile> images, int userId, string? deviceId, CancellationToken ct)
    {
        if (images.Count != 4) throw new ServiceProblem(400, "Envía exactamente cuatro imágenes en el campo images.");
        var files = new List<byte[]>();
        foreach (var image in images)
        {
            if (image.Length <= 0 || image.Length > 4 * 1024 * 1024)
                throw new ServiceProblem(400, "Cada imagen debe pesar entre 1 byte y 4 MB.");
            using var stream = new MemoryStream();
            await image.CopyToAsync(stream, ct);
            var bytes = stream.ToArray();
            var jpeg = bytes.Length >= 3 && bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255;
            var png = bytes.Length >= 8 && bytes.AsSpan(0, 8).SequenceEqual(new byte[] {137,80,78,71,13,10,26,10});
            if (!jpeg && !png) throw new ServiceProblem(400, "Usa imágenes JPEG o PNG.");
            files.Add(bytes);
        }
        var predictions = new List<List<Prediction>>();
        foreach (var file in files)
        {
            if (predictions.Count > 0) await Task.Delay(550, ct);
            predictions.Add(RecognitionRules.Normalize(await azure.Predict(file, ct)));
        }
        var minimum = config.GetValue("Recognition:MinimumConfidence", 0.90);
        if (!double.IsFinite(minimum) || minimum is < 0 or > 1)
            throw new ServiceProblem(503, "Recognition__MinimumConfidence debe estar entre 0 y 1.");
        var (pet, confidence, matches) = RecognitionRules.Compare(predictions, minimum);
        var id = Guid.NewGuid();
        var record = new Recognition(id, DateTimeOffset.UtcNow, pet, confidence, matches, 4, predictions,
            Enumerable.Range(0,4).Select(i => $"users/{userId}/images/{id:D}/{i}").ToList(), userId, deviceId);
        await azure.Save(record, files, ct);
        return record;
    }
}
