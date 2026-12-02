using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Infrastructure.Services;

public sealed class FotoCamaraService(InvernaderoDbContext db, TimeProvider tiempo) : IFotoCamaraService
{
    /// <summary>Fotos que se conservan por invernadero (una por hora ≈ el último día).</summary>
    public const int FotosConservadas = 24;

    public async Task<FotoCamaraDto> GuardarAsync(byte[] imagen, string contentType, int? invernaderoId,
        DateTime? fechaHora, CancellationToken ct = default)
    {
        var ahora = tiempo.GetUtcNow().UtcDateTime;
        // Una fecha en el futuro (reloj de la Raspberry mal) no puede quedar como "la más reciente"
        var fecha = fechaHora?.ToUniversalTime() is { } f && f <= ahora.AddMinutes(5) ? f : ahora;

        var foto = new FotoCamara
        {
            InvernaderoId = invernaderoId,
            FechaHora = fecha,
            ContentType = contentType,
            Imagen = imagen
        };
        db.FotosCamara.Add(foto);
        await db.SaveChangesAsync(ct);

        // Solo se guardan las últimas: las demás se borran (sin traer las imágenes a memoria)
        var viejas = await DelInvernadero(invernaderoId)
            .OrderByDescending(x => x.FechaHora).ThenByDescending(x => x.Id)
            .Skip(FotosConservadas)
            .Select(x => x.Id)
            .ToListAsync(ct);
        if (viejas.Count > 0)
            await db.FotosCamara.Where(x => viejas.Contains(x.Id)).ExecuteDeleteAsync(ct);

        return ADto(foto.Id, foto.InvernaderoId, foto.FechaHora, imagen.Length);
    }

    public async Task<FotoCamaraDto?> ObtenerUltimaAsync(int? invernaderoId, CancellationToken ct = default) =>
        await DelInvernadero(invernaderoId)
            .OrderByDescending(x => x.FechaHora).ThenByDescending(x => x.Id)
            .Select(x => ADto(x.Id, x.InvernaderoId, x.FechaHora, x.Imagen.Length))
            .FirstOrDefaultAsync(ct);

    public async Task<ImagenFoto?> ObtenerImagenAsync(int id, CancellationToken ct = default) =>
        await db.FotosCamara.AsNoTracking()
            .Where(x => x.Id == id)
            .Select(x => new ImagenFoto(x.Imagen, x.ContentType, DateTime.SpecifyKind(x.FechaHora, DateTimeKind.Utc)))
            .FirstOrDefaultAsync(ct);

    private IQueryable<FotoCamara> DelInvernadero(int? invernaderoId) =>
        db.FotosCamara.AsNoTracking().Where(x => x.InvernaderoId == invernaderoId);

    private static FotoCamaraDto ADto(int id, int? invernaderoId, DateTime fecha, int bytes) => new()
    {
        Id = id,
        InvernaderoId = invernaderoId,
        FechaHora = DateTime.SpecifyKind(fecha, DateTimeKind.Utc),
        Bytes = bytes
    };
}
