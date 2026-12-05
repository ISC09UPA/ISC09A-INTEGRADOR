using System.Net;
using System.Net.Mail;
using LockerSmart.Application.Interfaces;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace LockerSmart.Infrastructure.Services;

/// <summary>
/// Correo por SMTP (Azure Communication Services Email, Outlook, SendGrid, etc.).
/// Configuración: Correo:Smtp:Host, Puerto (587), Usuario, Password, Remitente.
/// </summary>
public sealed class SmtpEnviadorCorreo(IConfiguration cfg, ILogger<SmtpEnviadorCorreo> logger) : IEnviadorCorreo
{
    private string? Host => cfg["Correo:Smtp:Host"];
    private string? Remitente => cfg["Correo:Smtp:Remitente"];

    public bool Configurado => !string.IsNullOrWhiteSpace(Host) && !string.IsNullOrWhiteSpace(Remitente);

    public async Task EnviarAsync(string para, string asunto, string texto, CancellationToken ct = default)
    {
        if (!Configurado) throw new InvalidOperationException("Correo:Smtp no está configurado.");
        using var cliente = new SmtpClient(Host, int.TryParse(cfg["Correo:Smtp:Puerto"], out var p) ? p : 587)
        {
            EnableSsl = !string.Equals(cfg["Correo:Smtp:Ssl"], "false", StringComparison.OrdinalIgnoreCase),
            Credentials = string.IsNullOrWhiteSpace(cfg["Correo:Smtp:Usuario"]) ? null
                : new NetworkCredential(cfg["Correo:Smtp:Usuario"], cfg["Correo:Smtp:Password"]),
            Timeout = 10_000
        };
        using var mensaje = new MailMessage(Remitente!, para, asunto, texto);
        await cliente.SendMailAsync(mensaje, ct);
        logger.LogInformation("Correo enviado: {Asunto}", asunto);
    }
}
