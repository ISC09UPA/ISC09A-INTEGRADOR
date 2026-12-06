using System.Security.Claims;
using AlimentadorInteligente.API;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.Models;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DTOs;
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
var processor = new RecognitionProcessor(fake, config);
var controller = new FeederController(fake, processor);
controller.ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() };
controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", "42")], "test"));
try { await controller.Detect([], default); throw new Exception("Debió rechazar el lote"); }
catch (ServiceProblem e) { Check(e.Status == 400, "Exige cuatro imágenes"); }
List<IFormFile> files = Enumerable.Range(0, 4).Select(i => (IFormFile)new FormFile(new MemoryStream(new byte[] {255, 216, 255, 0}), 0, 4, "images", $"{i}.jpg")).ToList();
Check(await controller.Detect(files, default) is CreatedResult, "Una detección válida guarda el resultado");
Check(fake.PredictCalls == 4 && fake.Saved && fake.QueueCalls == 0, "Clasifica cuatro veces y no ordena comida automáticamente");
Check(controller.Feed() is ObjectResult { StatusCode: 410 }, "Bloquea el formato anterior de órdenes");
Check(fake.Record?.UserId == 42, "Guarda las fotos en el espacio del usuario autenticado");
await controller.History(default);
Check(fake.RequestedUserId == 42, "El historial usa el usuario de la sesión");
var recordId = fake.Record!.Id;
controller.HttpContext.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim("sub", "43")], "test"));
Check(await controller.Detection(recordId, default) is NotFoundObjectResult, "Otra cuenta no puede leer la detección");
Check(RecognitionRules.Compare([P("husky", .95), P("pug", .96), P("chihuahua", .97), P("san_bernardo", .94)]).Pet == "perro", "Agrupa las cuatro razas como perro antes de comparar");
Check(RecognitionRules.Normalize([new("husky", .94), new("pug", .03), new("gato", .02)]).Count == 2, "Devuelve especies sin repetir razas ni sumar su confianza");

var deviceConfig = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> {
    ["Device:Key"] = "only-a-device-test", ["Device:Id"] = "alimentador-01"
}).Build();
var devices = new FakeDevices();
var iot = new IotController(new FakeEvents(), deviceConfig, devices, processor) {
    ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
};
Check(await iot.Recognize("alimentador-01", files, default) is UnauthorizedObjectResult, "La Raspberry requiere su clave de dispositivo");
iot.Request.Headers["x-device-key"] = "only-a-device-test";
Check(await iot.Recognize("otro", files, default) is UnauthorizedObjectResult, "Rechaza un id de dispositivo distinto");
Check(await iot.Recognize("alimentador-01", files, default) is ConflictObjectResult, "Exige vincular el dispositivo antes de guardar imágenes");
devices.OwnerId = 42;
Check(await iot.Recognize("alimentador-01", files, default) is CreatedResult && fake.Record?.DeviceId == "alimentador-01", "La Raspberry guarda el lote para el dueño vinculado");
Check(fake.QueueCalls == 0, "Reconocer no envía órdenes al motor");
var wire = System.Text.Json.JsonSerializer.Serialize(new DeviceCommandDto("alimentador-01", "IDENTIFICAR", null, "uno"));
using (var json = System.Text.Json.JsonDocument.Parse(wire))
    Check(json.RootElement.GetProperty("comando").GetString() == "IDENTIFICAR" && json.RootElement.GetProperty("dispositivo").GetString() == "alimentador-01", "El JSON de órdenes coincide con el consumidor Python");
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
    public Recognition? Record;
    public int RequestedUserId;
    public Dictionary<string, bool> ConfigurationStatus() => new();
    public Task<List<Prediction>> Predict(byte[] image, CancellationToken ct) { PredictCalls++; return Task.FromResult(new List<Prediction> { new("gato", .99) }); }
    public Task Save(Recognition r, IReadOnlyList<byte[]> images, CancellationToken ct) { Saved = true; Record = r; return Task.CompletedTask; }
    public Task<Recognition?> Find(Guid id, int userId, CancellationToken ct) => Task.FromResult(Record?.UserId == userId && Record?.Id == id ? Record : null);
    public Task<List<Recognition>> History(int userId, CancellationToken ct) { RequestedUserId = userId; return Task.FromResult(new List<Recognition>()); }
    public Task<byte[]> Image(Guid id, int index, int userId, CancellationToken ct) => Task.FromResult(Array.Empty<byte>());
    public Task Queue(FeedCommand command, CancellationToken ct) { QueueCalls++; return Task.CompletedTask; }
    public Task<byte[]> Map(CancellationToken ct) => Task.FromResult(Array.Empty<byte>());
    public Task<string> Email(Recognition r, CancellationToken ct) => Task.FromResult("fake");
}

class FakeDevices : IDeviceDao
{
    public int? OwnerId;
    public Task<Device?> GetByIdAsync(string id) => Task.FromResult<Device?>(new Device { Id = id, UserId = OwnerId });
    public Task<Device?> GetByUserAsync(int userId) => GetByIdAsync("alimentador-01");
    public Task EnsureExistsAsync(string id) => Task.CompletedTask;
    public Task SetOwnerAsync(string id, int? userId) { OwnerId = userId; return Task.CompletedTask; }
    public Task UpdateStatusAsync(string id, decimal? pct, string? level, decimal? weight, DateTime at) => Task.CompletedTask;
}
class FakeEvents : IDeviceEventService
{
    public Task ProcessAsync(DeviceEventDto e, CancellationToken ct = default) => Task.CompletedTask;
}
