using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.DTOs;
using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Application.Services;

// Convierte los eventos de alimentador_inteligente.py en registros de la base de datos
public class DeviceEventService(IDeviceDao devices, IFeedingDao feedings, ILevelChangeDao levels, IPetDao pets, IAzureServices azure)
    : IDeviceEventService
{
    private const string NivelDepositoEvento = "NIVEL_DEPOSITO";

    public async Task ProcessAsync(DeviceEventDto e, CancellationToken ct = default)
    {
        var deviceId = e.Dispositivo?.Trim();
        if (!DeviceService.IsValidDeviceId(deviceId)) throw AppException.BadRequest("Campo 'dispositivo' inválido");
        var evento = e.Evento?.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(evento)) throw AppException.BadRequest("Falta el campo 'evento'");

        var at = e.HoraUtc?.UtcDateTime ?? DateTime.UtcNow;
        var depositoPct = Round(e.DepositoPct, 1);

        await devices.EnsureExistsAsync(deviceId!);

        if (evento == NivelDepositoEvento)
        {
            var nivel = e.Nivel?.Trim().ToUpperInvariant();
            if (!DepositLevel.IsValid(nivel)) throw AppException.BadRequest("Campo 'nivel' inválido");
            var anterior = e.NivelAnterior?.Trim().ToUpperInvariant();

            await levels.AddAsync(new LevelChange
            {
                DeviceId = deviceId!,
                Nivel = nivel!,
                NivelAnterior = DepositLevel.IsValid(anterior) ? anterior : null,
                Alerta = e.Alerta ?? DepositLevel.IsAlert(nivel),
                DepositoPct = depositoPct,
                CreatedAt = at,
            });
            await devices.UpdateStatusAsync(deviceId!, depositoPct, nivel, null, at);
            return;
        }

        if (!FeedingResult.All.Contains(evento)) throw AppException.BadRequest($"Evento desconocido: {evento}");

        var device = await devices.GetByIdAsync(deviceId!);
        var source = string.Equals(e.Modo?.Trim(), "manual", StringComparison.OrdinalIgnoreCase)
            ? FeedingSource.Manual
            : FeedingSource.Auto;
        var especie = e.Especie?.Trim().ToUpperInvariant();
        if (especie is { Length: > 20 }) especie = null;
        var nivelDeposito = e.NivelDeposito?.Trim().ToUpperInvariant();
        var antes = Round(e.PesoPlatoAntesG, 1);
        var despues = Round(e.PesoPlatoDespuesG, 1);

        string? imageUrl = null;
        if (e.RecognitionId is { } recognitionId && device?.UserId is { } ownerId)
        {
            var record = await azure.Find(recognitionId, ownerId, ct);
            if (record?.DeviceId == deviceId) imageUrl = $"/api/detections/{recognitionId}/images/0";
        }
        await feedings.AddAsync(new Feeding
        {
            PetId = await ResolvePetAsync(device?.UserId, e.MascotaId, especie),
            DeviceId = deviceId,
            Evento = evento,
            AmountG = ServedGrams(evento, antes, despues),
            Source = source,
            Especie = especie,
            Confianza = e.Confianza is { } c && double.IsFinite(c) ? Math.Round((decimal)Math.Clamp(c, 0, 1), 3) : null,
            DepositoPct = depositoPct,
            NivelDeposito = DepositLevel.IsValid(nivelDeposito) ? nivelDeposito : null,
            PesoPlatoAntesG = antes,
            PesoPlatoDespuesG = despues,
            DistanciaPresenciaMm = e.DistanciaPresenciaMm is { } mm && mm is >= 0 and < 100_000 ? (int)Math.Round(mm) : null,
            ImagenUrl = imageUrl,
            CreatedAt = at,
        });

        await devices.UpdateStatusAsync(deviceId!, depositoPct,
            DepositLevel.IsValid(nivelDeposito) ? nivelDeposito : null, despues ?? antes, at);
    }

    // A qué mascota se le anota el ciclo:
    //  - orden desde la app: la mascota elegida (si es del dueño del alimentador)
    //  - identificación por cámara: la mascota del dueño con esa especie (la más antigua si hay varias)
    private async Task<int?> ResolvePetAsync(int? ownerId, int? mascotaId, string? especie)
    {
        if (ownerId is null) return null;

        if (mascotaId is { } id)
        {
            var pet = await pets.GetByIdAsync(id);
            return pet?.UserId == ownerId ? pet.Id : null;
        }

        if (especie is null) return null;
        var species = especie.ToLowerInvariant();
        var match = (await pets.GetByUserAsync(ownerId.Value)).FirstOrDefault(p => p.Species == species);
        return match?.Id;
    }

    // El script no mide gramos directamente: abre la compuerta 1 s y pesa el plato antes y después
    private static int? ServedGrams(string evento, decimal? antes, decimal? despues)
    {
        if (evento != FeedingResult.Dispensado || antes is null || despues is null) return null;
        var grams = (int)Math.Round(despues.Value - antes.Value, MidpointRounding.AwayFromZero);
        return grams > 0 ? grams : null;
    }

    private static decimal? Round(double? value, int decimals)
        => value is { } v && double.IsFinite(v) && Math.Abs(v) < 1e7 ? Math.Round((decimal)v, decimals) : null;
}
