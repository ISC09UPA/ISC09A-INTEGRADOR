using System.Net;
using Azure;
using Azure.Communication.Email;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>App settings AcsEmail__ConnectionString, AcsEmail__Remitente y AcsEmail__Destinatarios (separados por coma).</summary>
public sealed class AcsEmailOpciones
{
    public string? ConnectionString { get; set; }

    /// <summary>DoNotReply@xxxx.azurecomm.net (dominio administrado por Azure conectado al recurso).</summary>
    public string? Remitente { get; set; }

    public string? Destinatarios { get; set; }

    public IReadOnlyList<string> ListaDestinatarios =>
        (Destinatarios ?? string.Empty).Split([',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}

/// <summary>Correo con Azure Communication Services Email.</summary>
public sealed class AcsCorreoNotificador(AcsEmailOpciones opciones) : INotificadorCorreo
{
    // Se crea al primer envío: una cadena mal pegada solo falla el correo, no el push ni la API
    private readonly Lazy<EmailClient> _cliente = new(() => new EmailClient(opciones.ConnectionString));

    public bool Configurado =>
        !string.IsNullOrWhiteSpace(opciones.ConnectionString) &&
        !string.IsNullOrWhiteSpace(opciones.Remitente) &&
        opciones.ListaDestinatarios.Count > 0;

    public async Task EnviarAsync(Alerta alerta, CancellationToken ct = default)
    {
        if (!Configurado)
            return;

        var titulo = WebUtility.HtmlEncode(alerta.Titulo);
        var mensaje = WebUtility.HtmlEncode(alerta.Mensaje);
        var fecha = alerta.FechaHora.ToString("dd/MM/yyyy HH:mm") + " UTC";
        var color = alerta.Nivel == "critica" ? "#b3261e" : alerta.Nivel == "advertencia" ? "#c77700" : "#2e7d32";
        var html = $"""
            <div style="font-family:Arial,sans-serif;max-width:520px">
              <h2 style="color:{color};margin:0 0 8px">{titulo}</h2>
              <p style="font-size:15px;color:#222">{mensaje}</p>
              <p style="font-size:12px;color:#666">{fecha} · Invernadero inteligente (RiegoSmart IA)</p>
            </div>
            """;

        var contenido = new EmailContent($"[Invernadero] {alerta.Titulo}")
        {
            Html = html,
            PlainText = $"{alerta.Titulo}\n\n{alerta.Mensaje}\n\n{fecha}"
        };
        var destinatarios = new EmailRecipients(opciones.ListaDestinatarios.Select(d => new EmailAddress(d)).ToList());
        var correo = new EmailMessage(opciones.Remitente, destinatarios, contenido);

        // Started: no se espera a que el correo se entregue, solo a que ACS lo acepte
        await _cliente.Value.SendAsync(WaitUntil.Started, correo, ct);
    }
}
