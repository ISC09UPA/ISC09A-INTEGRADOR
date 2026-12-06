using System.Text.Json;
using Azure.Messaging.ServiceBus;
using Microsoft.Extensions.Logging;
using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DTOs;

namespace AlimentadorInteligente.Infrastructure.Messaging;

// Deja la orden en la cola de comandos; la lee escuchar_comandos() de alimentador_inteligente.py
public sealed class ServiceBusCommandSender(ServiceBusConnection connection, ILogger<ServiceBusCommandSender> logger)
    : IDeviceCommandSender, IAsyncDisposable
{
    private readonly Lazy<ServiceBusSender?> _sender = new(
        () => connection.CommandsClient?.CreateSender(connection.Options.CommandsQueue));

    public bool IsConfigured => connection.CommandsClient is not null;

    public async Task SendAsync(DeviceCommandDto command, CancellationToken ct = default)
    {
        var sender = _sender.Value
            ?? throw AppException.Unavailable("El servidor no tiene configurada la cola de comandos de Service Bus");

        var message = new ServiceBusMessage(JsonSerializer.SerializeToUtf8Bytes(command))
        {
            ContentType = "application/json",
            MessageId = command.ComandoId,
            Subject = command.Comando,
            TimeToLive = TimeSpan.FromSeconds(Math.Max(10, connection.Options.CommandTtlSeconds)),
        };
        try
        {
            await sender.SendMessageAsync(message, ct);
        }
        catch (Exception ex) when (ex is ServiceBusException or UnauthorizedAccessException)
        {
            logger.LogError("No se pudo enviar la orden {Comando} a {Dispositivo}", command.Comando, command.Dispositivo);
            throw AppException.Unavailable("No se pudo enviar la orden al alimentador. Intenta de nuevo.");
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (_sender.IsValueCreated && _sender.Value is not null) await _sender.Value.DisposeAsync();
    }
}
