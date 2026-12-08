using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Reglas de alertas, consulta y registro de teléfonos para push.</summary>
public interface IAlertaService
{
    /// <summary>Revisa una lectura recién guardada (nunca lanza excepción).</summary>
    Task EvaluarLecturaAsync(LecturaSensor lectura, CancellationToken ct = default);

    /// <summary>Avisa de un riego recién guardado (nunca lanza excepción).</summary>
    Task EvaluarRiegoAsync(Riego riego, CancellationToken ct = default);

    /// <summary>
    /// Revisa un diagnóstico de la cámara de la Raspberry (nunca lanza excepción): nivel "critico" abre un episodio
    /// enfermedad_detectada (crítica, push y correo); un diagnóstico posterior sano lo cierra.
    /// </summary>
    Task EvaluarDiagnosticoCamaraAsync(Diagnostico diagnostico, CancellationToken ct = default);

    /// <summary>Lo llama el timer: alerta (una por desconexión) si la Raspberry lleva más de 5 min sin mandar datos.</summary>
    Task RevisarSinDatosAsync(CancellationToken ct = default);

    /// <summary>Leida es la del usuario que pregunta (cada quien marca las suyas).</summary>
    Task<IReadOnlyList<AlertaDto>> ObtenerAsync(FiltroAlertasDto filtro, int usuarioId, CancellationToken ct = default);
    Task<bool> MarcarLeidaAsync(int id, int usuarioId, CancellationToken ct = default);
    Task<int> MarcarTodasLeidasAsync(int? invernaderoId, int usuarioId, CancellationToken ct = default);
    /// <summary>Registra (o desactiva) el teléfono y lo liga al usuario de la sesión.</summary>
    Task RegistrarPushTokenAsync(RegistrarPushTokenDto dto, int usuarioId, CancellationToken ct = default);

    /// <summary>El teléfono deja de recibir push (sin sesión: la app lo llama cuando la sesión se cerró por 401).</summary>
    Task DesactivarPushTokenAsync(string token, CancellationToken ct = default);
}

/// <summary>Manda una alerta por correo (Azure Communication Services Email).</summary>
public interface INotificadorCorreo
{
    /// <summary>Hay cadena de conexión y remitente (los destinatarios salen de los usuarios).</summary>
    bool Configurado { get; }

    /// <summary>
    /// Manda la alerta a <paramref name="correosUsuarios"/> más los correos fijos de la configuración,
    /// sin duplicados y en BCC. Devuelve a cuántos se mandó (0 si no hay destinatarios).
    /// </summary>
    Task<int> EnviarAsync(Alerta alerta, IEnumerable<string> correosUsuarios, CancellationToken ct = default);
}

/// <summary>Manda una alerta por push a los teléfonos registrados (Expo Push API).</summary>
public interface INotificadorPush
{
    /// <summary>Devuelve los tokens que Expo reportó como no registrados (para desactivarlos).</summary>
    Task<IReadOnlyList<string>> EnviarAsync(Alerta alerta, IReadOnlyList<string> tokens, CancellationToken ct = default);
}
