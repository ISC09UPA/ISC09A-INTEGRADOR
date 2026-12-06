using System.Net;
using System.Text;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;
using AlimentadorInteligente.API.Controllers;
using AlimentadorInteligente.Application;
using AlimentadorInteligente.Domain;
using AlimentadorInteligente.Infrastructure;

static void Check(bool ok, string message)
{
    if (!ok) throw new Exception(message);
    Console.WriteLine("OK: " + message);
}
static List<Prediction> P(string name, double score) => [new(name, score)];
Check(RecognitionRules.Compare([P("gato", .94), P("gato", .93), P("pug", .99), P("gato", .95)]).Pet == "gato", "Confirma tres de cuatro aunque haya una imagen distinta");
Check(RecognitionRules.Compare([P("gato", .89), P("gato", .88), P("gato", .87), P("gato", .86)]).Pet is null, "Rechaza confianza insuficiente");
Check(RecognitionRules.Compare([P("gato", .99), P("gato", .99), P("pug", .99), P("pug", .99)]).Pet is null, "Rechaza empate");
Check(RecognitionRules.Compare([[], [], [], []]).Pet is null, "Rechaza respuestas vacías");
Check(RecognitionRules.Compare([P("otra", 1), P("otra", 1), P("otra", 1), P("otra", 1)]).Pet is null, "Rechaza clases ajenas al modelo");

var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> {
    ["Azure:CustomVision:Endpoint"] = "https://example.invalid",
    ["Azure:CustomVision:ProjectId"] = "project",
    ["Azure:CustomVision:PublishedName"] = "iteration",
    ["Azure:CustomVision:PredictionKey"] = "only-a-test",
    ["Azure:DeviceId"] = "test-device"
}).Build();
foreach (var code in new[] { 401, 403, 404, 429, 500 })
{
    var service = new AzureServices(config, new HttpClient(new FakeHttp((HttpStatusCode)code)));
    try { await service.Predict([1, 2, 3], default); throw new Exception("Debió fallar"); }
    catch (ServiceProblem e) { Check(e.Status == 502 && !e.Message.Contains("only-a-test"), "Error Azure " + code + " sin secretos"); }
}
var missing = new AzureServices(new ConfigurationBuilder().Build(), new HttpClient());
try { await missing.Predict([1], default); throw new Exception("Debió fallar"); }
catch (ServiceProblem e) { Check(e.Status == 503, "Configuración ausente devuelve 503"); }

var fake = new FakeAzure();
var controller = new FeederController(fake, config);
Check(await controller.Detect([], default) is BadRequestObjectResult, "Exige cuatro imágenes");
List<IFormFile> files = Enumerable.Range(0, 4).Select(i => (IFormFile)new FormFile(new MemoryStream(new byte[] {255, 216, 255, 0}), 0, 4, "images", $"{i}.jpg")).ToList();
Check(await controller.Detect(files, default) is CreatedResult, "Una detección válida guarda el resultado");
Check(fake.PredictCalls == 4 && fake.Saved && fake.QueueCalls == 0, "Clasifica cuatro veces y no ordena comida automáticamente");
Check(await controller.Feed(new FeedRequest(Guid.NewGuid(), 0), default) is BadRequestObjectResult, "Rechaza porción inválida");
Check(await controller.Feed(new FeedRequest(Guid.NewGuid(), 25), default) is AcceptedResult && fake.QueueCalls == 1, "La orden manual queda aceptada en la cola");
Console.WriteLine("Comprobaciones completadas sin llamadas reales a Azure ni activar hardware.");

class FakeHttp(HttpStatusCode status) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct) =>
        Task.FromResult(new HttpResponseMessage(status) { Content = new StringContent("{}", Encoding.UTF8, "application/json") });
}
class FakeAzure : IAzureServices
{
    public int PredictCalls, QueueCalls;
    public bool Saved;
    public Dictionary<string, bool> ConfigurationStatus() => new();
    public Task<List<Prediction>> Predict(byte[] image, CancellationToken ct) { PredictCalls++; return Task.FromResult(new List<Prediction> { new("gato", .99) }); }
    public Task Save(Recognition r, IReadOnlyList<byte[]> images, CancellationToken ct) { Saved = true; return Task.CompletedTask; }
    public Task<Recognition?> Find(Guid id, CancellationToken ct) => Task.FromResult<Recognition?>(null);
    public Task<List<Recognition>> History(CancellationToken ct) => Task.FromResult(new List<Recognition>());
    public Task<byte[]> Image(Guid id, int index, CancellationToken ct) => Task.FromResult(Array.Empty<byte>());
    public Task Queue(FeedCommand command, CancellationToken ct) { QueueCalls++; return Task.CompletedTask; }
    public Task<byte[]> Map(CancellationToken ct) => Task.FromResult(Array.Empty<byte>());
    public Task<string> Email(Recognition r, CancellationToken ct) => Task.FromResult("fake");
}
