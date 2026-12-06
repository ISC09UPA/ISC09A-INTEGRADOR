using Azure;
using Azure.Communication.Email;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// App settings AcsEmail__ConnectionString y el remitente: AcsEmail__Remitente (dirección completa) o, para usar un
/// dominio propio después, AcsEmail__Dominio (+ AcsEmail__UsuarioRemitente, DoNotReply por defecto), que tiene
/// prioridad. AcsEmail__Destinatarios (opcional, separados por coma) se suma a los usuarios con las alertas activadas.
/// El nombre visible ("RiegoSmart IA") no va en el código: es el "display name" del remitente en el dominio de ACS.
/// </summary>
public sealed class AcsEmailOpciones
{
    public string? ConnectionString { get; set; }

    /// <summary>DoNotReply@xxxx.azurecomm.net (dominio administrado por Azure conectado al recurso).</summary>
    public string? Remitente { get; set; }

    /// <summary>Dominio propio verificado en ACS (ej. riegosmart.mx). Si está, el remitente es UsuarioRemitente@Dominio.</summary>
    public string? Dominio { get; set; }

    public string UsuarioRemitente { get; set; } = "DoNotReply";

    /// <summary>Correos extra fijos (opcional).</summary>
    public string? Destinatarios { get; set; }

    /// <summary>La dirección con la que sale el correo, o null si no está configurada.</summary>
    public string? DireccionRemitente =>
        !string.IsNullOrWhiteSpace(Dominio) ? $"{UsuarioRemitente.Trim()}@{Dominio.Trim().TrimStart('@')}"
        : string.IsNullOrWhiteSpace(Remitente) ? null
        : Remitente.Trim();

    public IReadOnlyList<string> ListaDestinatarios =>
        (Destinatarios ?? string.Empty).Split([',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
}

/// <summary>
/// Correo con Azure Communication Services Email: alertas (un solo correo, destinatarios en BCC)
/// y códigos de verificación del registro. Los textos están en PlantillasCorreo.
/// </summary>
public sealed class AcsCorreoNotificador(AcsEmailOpciones opciones) : INotificadorCorreo, INotificadorCodigoVerificacion
{
    // Límite de ACS por mensaje (To + CC + BCC); con más destinatarios se parte en varios envíos
    private const int MaxDestinatariosPorCorreo = 50;

    // Se crea al primer envío: una cadena mal pegada solo falla el correo, no el push ni la API
    private readonly Lazy<EmailClient> _cliente = new(() => new EmailClient(opciones.ConnectionString));

    public bool Configurado =>
        !string.IsNullOrWhiteSpace(opciones.ConnectionString) && opciones.DireccionRemitente is not null;

    /// <summary>Correos de los usuarios + los fijos de la configuración, sin vacíos ni duplicados (sin importar mayúsculas).</summary>
    public static IReadOnlyList<string> CombinarDestinatarios(IEnumerable<string> correosUsuarios, IEnumerable<string> correosFijos) =>
        correosUsuarios.Concat(correosFijos)
            .Where(c => !string.IsNullOrWhiteSpace(c))
            .Select(c => c.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

    /// <summary>Asunto, texto plano y HTML juntos (ACS manda las dos versiones).</summary>
    public static EmailContent Contenido(CorreoArmado correo) => new(correo.Asunto)
    {
        PlainText = correo.Texto,
        Html = correo.Html
    };

    public async Task<int> EnviarAsync(Alerta alerta, IEnumerable<string> correosUsuarios, CancellationToken ct = default)
    {
        if (!Configurado)
            return 0;

        var destinatarios = CombinarDestinatarios(correosUsuarios, opciones.ListaDestinatarios);
        if (destinatarios.Count == 0)
            return 0;

        var contenido = Contenido(PlantillasCorreo.Alerta(alerta));
        foreach (var grupo in destinatarios.Chunk(MaxDestinatariosPorCorreo))
        {
            // Todos en BCC: ningún usuario ve el correo de los demás
            var bcc = grupo.Select(d => new EmailAddress(d)).ToList();
            var correo = new EmailMessage(opciones.DireccionRemitente, new EmailRecipients(to: [], cc: [], bcc: bcc), contenido);

            // Started: no se espera a que el correo se entregue, solo a que ACS lo acepte
            await _cliente.Value.SendAsync(WaitUntil.Started, correo, ct);
        }
        return destinatarios.Count;
    }

    public Task EnviarCodigoRecuperacionAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default) =>
        EnviarCodigoAsync(email, PlantillasCorreo.CodigoRecuperacion(nombre, codigo, (int)vigencia.TotalMinutes), ct);

    public Task EnviarCodigoAsync(string email, string nombre, string codigo, TimeSpan vigencia, CancellationToken ct = default) =>
        EnviarCodigoAsync(email, PlantillasCorreo.CodigoVerificacion(nombre, codigo, (int)vigencia.TotalMinutes), ct);

    private async Task EnviarCodigoAsync(string email, CorreoArmado armado, CancellationToken ct)
    {
        if (!Configurado)
            throw new InvalidOperationException("Falta AcsEmail__ConnectionString o el remitente (AcsEmail__Remitente o AcsEmail__Dominio) para mandar el código.");

        // Started: ACS aceptó el correo (la entrega tarda unos segundos)
        await _cliente.Value.SendAsync(WaitUntil.Started, new EmailMessage(opciones.DireccionRemitente, email, Contenido(armado)), ct);
    }
}
