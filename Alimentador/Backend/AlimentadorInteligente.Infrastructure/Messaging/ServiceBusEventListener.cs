using System.Text.Json;
using Azure.Messaging.ServiceBus;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.Infrastructure.Messaging;

// Lee la cola donde alimentador_inteligente.py manda sus eventos (enviar_evento) y los guarda
public sealed class ServiceBusEventListener(
    ServiceBusConnection connection,
    IServiceScopeFactory scopes,
    ILogger<ServiceBusEventListener> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (connection.Client is null) return;

        var queue = connection.Options.EventsQueue;
        await using var processor = connection.Client.CreateProcessor(queue, new ServiceBusProcessorOptions
        {
            AutoCompleteMessages = false,
            MaxConcurrentCalls = 1,   // en orden: los cambios de nivel y el estado del plato no se pisan
        });
        processor.ProcessMessageAsync += HandleAsync;
        processor.ProcessErrorAsync += args =>
        {
            logger.LogWarning(args.Exception, "Error en la cola {Queue} ({Source})", queue, args.ErrorSource);
            return Task.CompletedTask;
        };

        try
        {
            await processor.StartProcessingAsync(stoppingToken);
            logger.LogInformation("Escuchando eventos de la Raspberry en la cola {Queue}", queue);
            await Task.Delay(Timeout.Infinite, stoppingToken);
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
        }
        catch (Exception ex)
        {
            // No tumbar la API si Service Bus falla al arrancar
            logger.LogError(ex, "No se pudo iniciar la lectura de la cola {Queue}", queue);
            return;
        }

        await processor.StopProcessingAsync(CancellationToken.None);
    }

    private async Task HandleAsync(ProcessMessageEventArgs args)
    {
        DeviceEventDto? evento;
        try
        {
            evento = JsonSerializer.Deserialize<DeviceEventDto>(args.Message.Body.ToString());
        }
        catch (JsonException ex)
        {
            await args.DeadLetterMessageAsync(args.Message, "JSON inválido", ex.Message, args.CancellationToken);
            return;
        }
        if (evento is null)
        {
            await args.DeadLetterMessageAsync(args.Message, "JSON inválido", "Mensaje vacío", args.CancellationToken);
            return;
        }

        try
        {
            await using var scope = scopes.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<IDeviceEventService>().ProcessAsync(evento, args.CancellationToken);
            await args.CompleteMessageAsync(args.Message, args.CancellationToken);
        }
        catch (AppException ex)
        {
            // Datos que nunca van a ser válidos: a la cola de mensajes muertos para revisarlos
            logger.LogWarning("Evento descartado de {Dispositivo}: {Error}", evento.Dispositivo, ex.Message);
            await args.DeadLetterMessageAsync(args.Message, "Evento inválido", ex.Message, args.CancellationToken);
        }
        // Otros errores (p. ej. sin base de datos): se lanza y Service Bus lo reintenta
    }
}
