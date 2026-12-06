using Azure.Messaging.ServiceBus;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace AlimentadorInteligente.Infrastructure.Messaging;

// Un solo ServiceBusClient para toda la app. Client = null si no hay cadena de conexión.
public sealed class ServiceBusConnection : IAsyncDisposable
{
    public ServiceBusClient? Client { get; }
    public ServiceBusOptions Options { get; }

    public ServiceBusConnection(IOptions<ServiceBusOptions> options, ILogger<ServiceBusConnection> logger)
    {
        Options = options.Value;
        if (string.IsNullOrWhiteSpace(Options.ConnectionString))
        {
            logger.LogWarning("ServiceBus:ConnectionString vacío: no se leerán eventos de la Raspberry ni se enviarán órdenes.");
            return;
        }
        try
        {
            Client = new ServiceBusClient(Options.ConnectionString);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "ServiceBus:ConnectionString inválido");
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (Client is not null) await Client.DisposeAsync();
    }
}
