using Azure.Messaging.ServiceBus;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace AlimentadorInteligente.Infrastructure.Messaging;

public sealed class ServiceBusConnection : IAsyncDisposable
{
    public ServiceBusClient? CommandsClient { get; }
    public ServiceBusClient? EventsClient { get; }
    public ServiceBusOptions Options { get; }
    public ServiceBusConnection(IOptions<ServiceBusOptions> options, ILogger<ServiceBusConnection> logger)
    {
        Options = options.Value;
        CommandsClient = Create(Options.CommandsConnectionString ?? Options.ConnectionString, logger);
        EventsClient = Create(Options.EventsConnectionString ?? Options.ConnectionString, logger);
    }
    private static ServiceBusClient? Create(string? value, ILogger logger)
    {
        if (string.IsNullOrWhiteSpace(value)) return null;
        try { return new ServiceBusClient(value, new ServiceBusClientOptions { TransportType = ServiceBusTransportType.AmqpWebSockets }); }
        catch (Exception) { logger.LogWarning("Una conexión de Service Bus no es válida. Revisa las variables de entorno."); return null; }
    }
    public async ValueTask DisposeAsync()
    {
        if (CommandsClient is not null) await CommandsClient.DisposeAsync();
        if (EventsClient is not null) await EventsClient.DisposeAsync();
    }
}
