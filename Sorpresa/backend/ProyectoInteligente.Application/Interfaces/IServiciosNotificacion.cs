namespace LockerSmart.Application.Interfaces;

/// <summary>Envía correos (recuperación de contraseña).</summary>
public interface IEnviadorCorreo
{
    bool Configurado { get; }
    Task EnviarAsync(string para, string asunto, string texto, CancellationToken ct = default);
}

/// <summary>Notificaciones push al celular (Expo Push).</summary>
public interface INotificadorPush
{
    /// <summary>Nunca lanza excepción: si falla solo se registra.</summary>
    Task EnviarAsync(int usuarioId, string titulo, string mensaje, object? datos = null, CancellationToken ct = default);
}
