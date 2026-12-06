using System.Text.Json.Serialization;

namespace AlimentadorInteligente.Domain.DTOs;

// Evento que manda alimentador_inteligente.py a la cola "eventos-alimentador" de Service Bus
// (o a POST /api/iot/events). Hay dos tipos:
//   - ciclo:  evento = DISPENSADO, PLATO_LLENO, DEPOSITO_BAJO, SIN_IDENTIFICACION, ...
//   - nivel:  evento = NIVEL_DEPOSITO
public record DeviceEventDto
{
    [JsonPropertyName("dispositivo")] public string? Dispositivo { get; init; }
    [JsonPropertyName("hora_utc")] public DateTimeOffset? HoraUtc { get; init; }
    [JsonPropertyName("evento")] public string? Evento { get; init; }

    // Ciclo de dispensado
    [JsonPropertyName("modo")] public string? Modo { get; init; }                 // automatico | manual
    [JsonPropertyName("especie")] public string? Especie { get; init; }           // PERRO, GATO, CONEJO
    [JsonPropertyName("confianza")] public double? Confianza { get; init; }
    [JsonPropertyName("deposito_pct")] public double? DepositoPct { get; init; }
    [JsonPropertyName("nivel_deposito")] public string? NivelDeposito { get; init; }
    [JsonPropertyName("peso_plato_antes_g")] public double? PesoPlatoAntesG { get; init; }
    [JsonPropertyName("peso_plato_despues_g")] public double? PesoPlatoDespuesG { get; init; }
    [JsonPropertyName("distancia_presencia_mm")] public double? DistanciaPresenciaMm { get; init; }
    [JsonPropertyName("imagen_url")] public string? ImagenUrl { get; init; }
    [JsonPropertyName("mascota_id")] public int? MascotaId { get; init; }        // solo si la orden vino de la app
    [JsonPropertyName("comando_id")] public string? ComandoId { get; init; }

    [JsonPropertyName("recognition_id")] public Guid? RecognitionId { get; init; }

    // Cambio de nivel del depósito
    [JsonPropertyName("nivel")] public string? Nivel { get; init; }
    [JsonPropertyName("nivel_anterior")] public string? NivelAnterior { get; init; }
    [JsonPropertyName("alerta")] public bool? Alerta { get; init; }
}

// Orden que el backend deja en la cola "comandos-alimentador" para la Raspberry
public record DeviceCommandDto(
    [property: JsonPropertyName("dispositivo")] string Dispositivo,
    [property: JsonPropertyName("comando")] string Comando,
    [property: JsonPropertyName("mascota_id")] int? MascotaId,
    [property: JsonPropertyName("comando_id")] string ComandoId);

// Lo que ve la app del alimentador vinculado
public record DeviceDto(
    string Id,
    string? NivelDeposito,
    decimal? DepositoPct,
    decimal? PesoPlatoG,
    bool Alerta,
    DateTime? LastSeenAt,
    DateTime CreatedAt);

// GET /api/device -> { "device": null } si el usuario no ha vinculado su Raspberry
public record MyDeviceResponseDto(DeviceDto? Device);

public record LinkDeviceRequestDto(string? DeviceId);

public record LevelChangeDto(int Id, string Nivel, string? NivelAnterior, bool Alerta, decimal? DepositoPct, DateTime CreatedAt);
