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

    /// <summary>Lo llama el timer: alerta si la Raspberry lleva más de 5 min sin mandar datos.</summary>
    Task RevisarSinDatosAsync(CancellationToken ct = default);

    Task<IReadOnlyList<AlertaDto>> ObtenerAsync(FiltroAlertasDto filtro, CancellationToken ct = default);
    Task<bool> MarcarLeidaAsync(int id, CancellationToken ct = default);
    Task<int> MarcarTodasLeidasAsync(int? invernaderoId, CancellationToken ct = default);
    Task RegistrarPushTokenAsync(RegistrarPushTokenDto dto, CancellationToken ct = default);
}

/// <summary>Manda una alerta por correo (Azure Communication Services Email).</summary>
public interface INotificadorCorreo
{
    bool Configurado { get; }
    Task EnviarAsync(Alerta alerta, CancellationToken ct = default);
}

/// <summary>Manda una alerta por push a los teléfonos registrados (Expo Push API).</summary>
public interface INotificadorPush
{
    /// <summary>Devuelve los tokens que Expo reportó como no registrados (para desactivarlos).</summary>
    Task<IReadOnlyList<string>> EnviarAsync(Alerta alerta, IReadOnlyList<string> tokens, CancellationToken ct = default);
}
