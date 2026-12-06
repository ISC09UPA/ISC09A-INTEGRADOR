using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using Azure;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Azure.Messaging.ServiceBus;
using Azure.Communication.Email;
using Microsoft.Extensions.Configuration;
using AlimentadorInteligente.Application;
using AlimentadorInteligente.Domain;

namespace AlimentadorInteligente.Infrastructure;

// Cada método usa un servicio. Las credenciales se leen del entorno del servidor.
public sealed class AzureServices(IConfiguration config, HttpClient http) : IAzureServices
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private string Value(string name) => config["Azure:" + name] ?? "";
    private string Required(string name) => !string.IsNullOrWhiteSpace(Value(name)) ? Value(name)
        : throw new ServiceProblem(503, "Falta configurar Azure__" + name.Replace(":", "__") + ".");

    public Dictionary<string, bool> ConfigurationStatus() => new()
    {
        ["customVision"] = Has("CustomVision:Endpoint", "CustomVision:PredictionKey", "CustomVision:ProjectId", "CustomVision:PublishedName"),
        ["blob"] = Has("Storage:ConnectionString", "Storage:Container"),
        ["serviceBus"] = Has("ServiceBus:ConnectionString", "ServiceBus:Queue", "DeviceId"),
        ["maps"] = Has("Maps:Key", "Maps:Latitude", "Maps:Longitude"),
        ["email"] = Has("Email:ConnectionString", "Email:Sender", "Email:Recipient")
    };
    private bool Has(params string[] names) => names.All(n => !string.IsNullOrWhiteSpace(Value(n)));

    public async Task<List<Prediction>> Predict(byte[] image, CancellationToken ct)
    {
        var endpoint = Required("CustomVision:Endpoint").TrimEnd('/');
        if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || uri.Scheme != "https" || uri.AbsolutePath != "/")
            throw new ServiceProblem(503, "El endpoint de predicción debe ser la URL HTTPS base del recurso, sin /customvision.");
        var project = Uri.EscapeDataString(Required("CustomVision:ProjectId"));
        var iteration = Uri.EscapeDataString(Required("CustomVision:PublishedName"));
        using var request = new HttpRequestMessage(HttpMethod.Post,
            $"{endpoint}/customvision/v3.0/Prediction/{project}/classify/iterations/{iteration}/image");
        request.Headers.Add("Prediction-Key", Required("CustomVision:PredictionKey"));
        request.Content = new ByteArrayContent(image);
        request.Content.Headers.ContentType = new("application/octet-stream");
        using var response = await http.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode) throw new ServiceProblem(502, (int)response.StatusCode switch
        {
            401 or 403 => "Custom Vision rechazó la autenticación. Revisa la Prediction Key del recurso de predicción y su endpoint.",
            404 => "Custom Vision no encontró el proyecto o la iteración publicada. Revisa ProjectId y PublishedName.",
            429 => "Custom Vision limitó las consultas. Espera antes de intentar otra vez.",
            400 => "Custom Vision rechazó la imagen o la configuración del proyecto de clasificación.",
            _ => "Custom Vision no pudo atender la consulta."
        });
        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
        var predictions = json.RootElement.GetProperty("predictions").EnumerateArray()
            .Select(p => new Prediction(p.GetProperty("tagName").GetString()!, p.GetProperty("probability").GetDouble()))
            .Where(p => double.IsFinite(p.Probability) && p.Probability is >= 0 and <= 1)
            .OrderByDescending(p => p.Probability).ToList();
        return predictions;
    }

    private BlobContainerClient Container() => new(Required("Storage:ConnectionString"), Required("Storage:Container"));
    private static string RecordPath(Guid id) => $"records/{id:D}.json";

    public async Task Save(Recognition recognition, IReadOnlyList<byte[]> images, CancellationToken ct)
    {
        var container = Container();
        // El contenedor lo crea el despliegue; permanece privado.
        for (var i = 0; i < images.Count; i++)
        {
            await container.GetBlobClient(recognition.Images[i]).UploadAsync(new BinaryData(images[i]),
                new BlobUploadOptions { HttpHeaders = new BlobHttpHeaders { ContentType = "application/octet-stream" } }, ct);
        }
        // Publicamos el registro solo cuando todas las imágenes quedaron guardadas.
        await container.GetBlobClient(RecordPath(recognition.Id))
            .UploadAsync(BinaryData.FromObjectAsJson(recognition, Json), cancellationToken: ct);
        var reverseTime = DateTimeOffset.MaxValue.UtcTicks - recognition.CreatedAt.UtcTicks;
        await container.GetBlobClient($"history/{reverseTime:D19}-{recognition.Id:D}.json")
            .UploadAsync(BinaryData.FromObjectAsJson(recognition, Json), cancellationToken: ct);
    }

    public async Task<Recognition?> Find(Guid id, CancellationToken ct)
    {
        try
        {
            var result = await Container().GetBlobClient(RecordPath(id)).DownloadContentAsync(ct);
            return result.Value.Content.ToObjectFromJson<Recognition>(Json);
        }
        catch (RequestFailedException e) when (e.Status == 404) { return null; }
    }

    public async Task<List<Recognition>> History(CancellationToken ct)
    {
        var container = Container();
        var records = new List<Recognition>();
        await foreach (var blob in container.GetBlobsAsync(BlobTraits.None, BlobStates.None, "history/", ct))
        {
            var content = await container.GetBlobClient(blob.Name).DownloadContentAsync(ct);
            var record = content.Value.Content.ToObjectFromJson<Recognition>(Json);
            if (record is not null) records.Add(record);
            if (records.Count >= 50) break;
        }
        return records;
    }

    public async Task<byte[]> Image(Guid id, int index, CancellationToken ct)
    {
        var record = await Find(id, ct) ?? throw new ServiceProblem(404, "No existe esa detección.");
        if (index < 0 || index >= record.Images.Count) throw new ServiceProblem(404, "No existe esa imagen.");
        return (await Container().GetBlobClient(record.Images[index]).DownloadContentAsync(ct)).Value.Content.ToArray();
    }

    public async Task Queue(FeedCommand command, CancellationToken ct)
    {
        await using var client = new ServiceBusClient(Required("ServiceBus:ConnectionString"),
            new ServiceBusClientOptions { TransportType = ServiceBusTransportType.AmqpWebSockets });
        await using var sender = client.CreateSender(Required("ServiceBus:Queue"));
        await sender.SendMessageAsync(new ServiceBusMessage(BinaryData.FromObjectAsJson(command, Json))
        {
            MessageId = command.Id.ToString("D"), ContentType = "application/json",
            Subject = "feed.requested", TimeToLive = TimeSpan.FromMinutes(2)
        }, ct);
    }

    public async Task<byte[]> Map(CancellationToken ct)
    {
        if (!double.TryParse(Required("Maps:Latitude"), CultureInfo.InvariantCulture, out var lat) || lat is < -90 or > 90 || !double.IsFinite(lat)
            || !double.TryParse(Required("Maps:Longitude"), CultureInfo.InvariantCulture, out var lon) || lon is < -180 or > 180 || !double.IsFinite(lon))
            throw new ServiceProblem(503, "Configura latitud y longitud válidas del alimentador.");
        var center = FormattableString.Invariant($"{lon},{lat}");
        using var request = new HttpRequestMessage(HttpMethod.Get,
            "https://atlas.microsoft.com/map/static?api-version=2024-04-01&tilesetId=microsoft.base.road&zoom=16&width=600&height=400&center=" + center);
        request.Headers.Add("subscription-key", Required("Maps:Key"));
        using var response = await http.SendAsync(request, ct);
        if (!response.IsSuccessStatusCode) throw new ServiceProblem(502, "Azure Maps rechazó la consulta. Revisa la clave y la configuración.");
        return await response.Content.ReadAsByteArrayAsync(ct);
    }

    public async Task<string> Email(Recognition recognition, CancellationToken ct)
    {
        var client = new EmailClient(Required("Email:ConnectionString"));
        var content = new EmailContent("Resultado del alimentador")
        {
            PlainText = $"Detección: {recognition.Id}. Mascota: {recognition.Pet ?? "sin confirmar"}. " +
                $"Confianza: {recognition.Confidence:P1}. Coincidencias: {recognition.Matches}/{recognition.TotalImages}. " +
                "Este mensaje informa el reconocimiento; no confirma que se haya dispensado comida."
        };
        var operation = await client.SendAsync(WaitUntil.Started,
            new EmailMessage(Required("Email:Sender"), Required("Email:Recipient"), content), ct);
        return operation.Id; // Aceptado para envío; no significa entregado.
    }
}
