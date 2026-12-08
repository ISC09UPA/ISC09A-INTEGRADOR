namespace LockerSmart.Application.Interfaces;

/// <summary>
/// Mensaje que el backend empuja por WebSocket a la app.
/// <para><c>UsuarioId</c> = solo ese usuario (y los administradores);
/// <c>null</c> = todas las sesiones conectadas.</para>
/// </summary>
public sealed record MensajeTiempoReal(string Tipo, int? UsuarioId, object Datos);

/// <summary>Publica cambios de estado (comandos, rentas, lockers) a las apps conectadas.</summary>
public interface INotificadorTiempoReal
{
    /// <summary>Nunca lanza excepción: un cliente caído no debe afectar la operación.</summary>
    Task NotificarAsync(MensajeTiempoReal mensaje, CancellationToken cancellationToken = default);
}

/// <summary>Implementación vacía para procesos sin WebSocket (pruebas, herramientas).</summary>
public sealed class NotificadorNulo : INotificadorTiempoReal
{
    public static readonly NotificadorNulo Instancia = new();
    public Task NotificarAsync(MensajeTiempoReal mensaje, CancellationToken cancellationToken = default) =>
        Task.CompletedTask;
}
