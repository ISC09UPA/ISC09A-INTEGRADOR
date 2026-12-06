namespace AlimentadorInteligente.Infrastructure.Messaging;

// Sección "ServiceBus" de appsettings / user-secrets / variables de entorno de Azure
public class ServiceBusOptions
{
    public string? ConnectionString { get; set; }
    public string? CommandsConnectionString { get; set; }
    public string? EventsConnectionString { get; set; }

    // Cola donde la Raspberry manda sus eventos (SERVICEBUS_QUEUE en el .env de la Raspberry)
    public string EventsQueue { get; set; } = "eventos-alimentador";

    // Cola donde el backend deja las órdenes de la app (SERVICEBUS_COMMANDS_QUEUE en el .env)
    public string CommandsQueue { get; set; } = "feed-commands";

    // Si la Raspberry está apagada, la orden caduca y no se sirve horas después
    public int CommandTtlSeconds { get; set; } = 120;
}
