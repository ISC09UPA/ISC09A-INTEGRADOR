using System.Net;
using Azure;
using Azure.Communication.Email;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// App settings AcsEmail__ConnectionString y AcsEmail__Remitente (obligatorios) y AcsEmail__Destinatarios
/// (opcional, separados por coma: se suman a los usuarios que tienen activadas las alertas).
/// </summary>
public sealed class AcsEmailOpciones
{
    public string? ConnectionString { get; set; }

    /// <summary>DoNotReply@xxxx.azurecomm.net (dominio administrado por Azure conectado al recurso).</summary>
    public string? Remitente { get; set; }

    /// <summary>Correos extra fijos (opcional).</summary>
    public string? Destinatarios { get; set; }

    public IReadOnlyList<string> ListaDestinatarios =>
        (Destinatarios ?? string.Empty).Split([',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}

/// <summary>
/// Correo con Azure Communication Services Email: alertas (un solo correo, destinatarios en BCC)
/// y códigos de verificación del registro.
/// </summary>
public sealed class AcsCorreoNotificador(AcsEmailOpciones opciones) : INotificadorCorreo, INotificadorCodigoVerificacion
{
    // Límite de ACS por mensaje (To + CC + BCC); con más destinatarios se parte en varios envíos
    private const int MaxDestinatariosPorCorreo = 50;

    // Se crea al primer envío: una cadena mal pegada solo falla el correo, no el push ni la API
    private readonly Lazy<EmailClient> _cliente = new(() => new EmailClient(opciones.ConnectionString));

    public bool Configurado =>
        !string.IsNullOrWhiteSpace(opciones.ConnectionString) &&
        !string.IsNullOrWhiteSpace(opciones.Remitente);

    /// <summary>Correos de los usuarios + los fijos de la configuración, sin vacíos ni duplicados (sin importar mayúsculas).</summary>
    public static IReadOnlyList<string> CombinarDestinatarios(IEnumerable<string> correosUsuarios, IEnumerable<string> correosFijos) =>
        correosUsuarios.Concat(correosFijos)
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Select(c => c.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

    public async Task<int> EnviarAsync(Alerta alerta, IEnumerable<string> correosUsuarios, CancellationToken ct = default)
    {
        if (!Configurado)
            return 0;

        var destinatarios = CombinarDestinatarios(correosUsuarios, opciones.ListaDestinatarios);
        if (destinatarios.Count == 0)
            return 0;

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

        foreach (var grupo in destinatarios.Chunk(MaxDestinatariosPorCorreo))
        {
            // Todos en BCC: ningún usuario ve el correo de los demás
            var bcc = grupo.Select(d => new EmailAddress(d)).ToList();
            var correo = new EmailMessage(opciones.Remitente, new EmailRecipients(to: [], cc: [], bcc: bcc), contenido);

            // Started: no se espera a que el correo se entregue, solo a que ACS lo acepte
            await _cliente.Value.SendAsync(WaitUntil.Started, correo, ct);
        }
        return destinatarios.Count;
    }

    public Task EnviarCodigoRecuperacionAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default)
    {
        if (!Configurado)
            throw new InvalidOperationException("Falta AcsEmail__ConnectionString o AcsEmail__Remitente para mandar el código.");

        var minutos = (int)vigencia.TotalMinutes;
        var saludo = WebUtility.HtmlEncode(nombre);
        var html = $"""
            <div style="font-family:Arial,sans-serif;max-width:520px">
              <h2 style="color:#2e7d32;margin:0 0 8px">Restablece tu contraseña</h2>
              <p style="font-size:15px;color:#222">Hola {saludo}, este es tu código para poner una contraseña nueva en RiegoSmart IA:</p>
              <p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#1b5e20;margin:16px 0">{codigo}</p>
              <p style="font-size:13px;color:#555">Vence en {minutos} minutos. Si no lo pediste, ignora este correo: tu contraseña no cambia.</p>
            </div>
            """;
        var contenido = new EmailContent($"Tu código para restablecer la contraseña: {codigo}")
        {
            Html = html,
            PlainText = $"Hola {nombre}, tu código para restablecer la contraseña de RiegoSmart IA es {codigo}. " +
                        $"Vence en {minutos} minutos.\nSi no lo pediste, ignora este correo: tu contraseña no cambia."
        };
        return _cliente.Value.SendAsync(WaitUntil.Started, new EmailMessage(opciones.Remitente, email, contenido), ct);
    }

    public async Task EnviarCodigoAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default)
    {
        if (!Configurado)
            throw new InvalidOperationException("Falta AcsEmail__ConnectionString o AcsEmail__Remitente para mandar el código.");

        var minutos = (int)vigencia.TotalMinutes;
        var saludo = WebUtility.HtmlEncode(nombre);
        var html = $"""
            <div style="font-family:Arial,sans-serif;max-width:520px">
              <h2 style="color:#2e7d32;margin:0 0 8px">Verifica tu correo</h2>
              <p style="font-size:15px;color:#222">Hola {saludo}, este es tu código para activar tu cuenta de RiegoSmart IA:</p>
              <p style="font-size:32px;font-weight:bold;letter-spacing:8px;color:#1b5e20;margin:16px 0">{codigo}</p>
              <p style="font-size:13px;color:#555">Vence en {minutos} minutos. Si no creaste una cuenta, ignora este correo.</p>
            </div>
            """;
        var contenido = new EmailContent($"Tu código de verificación: {codigo}")
        {
            Html = html,
            PlainText = $"Hola {nombre}, tu código de verificación de RiegoSmart IA es {codigo}. Vence en {minutos} minutos.\nSi no creaste una cuenta, ignora este correo."
        };
        var correo = new EmailMessage(opciones.Remitente, email, contenido);

        // Started: ACS aceptó el correo (la entrega tarda unos segundos)
        await _cliente.Value.SendAsync(WaitUntil.Started, correo, ct);
    }
}
