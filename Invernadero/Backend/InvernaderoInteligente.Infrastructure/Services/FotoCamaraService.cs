using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// Fotos de la cámara de la Raspberry: la imagen va a Blob Storage, en la base quedan sus datos y se analiza
/// con Custom Vision (Diagnostico con origen "camara"). Si el análisis falla, la foto queda guardada igual.
/// </summary>
public sealed class FotoCamaraService(
    InvernaderoDbContext db,
    IAlmacenFotos almacen,
    IDiagnosticoService diagnosticos,
    TimeProvider tiempo,
    ILogger<FotoCamaraService> logger) : IFotoCamaraService
{
    /// <summary>Tiempo máximo del análisis (la Raspberry espera 30 s la respuesta).</summary>
    public static readonly TimeSpan TiempoMaximoAnalisis = TimeSpan.FromSeconds(20);

    public async Task<FotoCamaraDto> GuardarAsync(byte[] imagen, string contentType, int? invernaderoId,
        DateTime? fechaHora, CancellationToken ct = default)
    {
        var ahora = tiempo.GetUtcNow().UtcDateTime;
        // Una fecha en el futuro (reloj de la Raspberry mal) no puede quedar como "la más reciente"
        var fecha = fechaHora?.ToUniversalTime() is { } f && f <= ahora.AddMinutes(5) ? f : ahora;

        // Primero Blob: si falla, no queda una fila sin imagen (503 y la Raspberry la conserva)
        var nombre = NombresFoto.Nuevo(NombresFoto.Camara, ahora, contentType);
        await almacen.GuardarAsync(nombre, imagen, contentType, ct);

        var foto = new FotoCamara
        {
            InvernaderoId = invernaderoId,
            FechaHora = fecha,
            ContentType = contentType,
            BlobNombre = nombre,
            Bytes = imagen.Length
        };
        db.FotosCamara.Add(foto);
        await db.SaveChangesAsync(ct);

        await AnalizarAsync(imagen, invernaderoId, nombre);
        return ADto(foto);
    }

    private async Task AnalizarAsync(byte[] imagen, int? invernaderoId, string nombre)
    {
        // Con su propio límite de tiempo: si la Raspberry corta la conexión, el análisis termina igual
        using var limite = new CancellationTokenSource(TiempoMaximoAnalisis);
        try
        {
            var diagnostico = await diagnosticos.AnalizarCamaraAsync(imagen, invernaderoId, nombre, limite.Token);
            if (diagnostico is not null)
                logger.LogInformation("Foto de la cámara {Nombre}: diagnóstico {Id} ({Estado})",
                    nombre, diagnostico.Id, diagnostico.Estado ?? "sin estado");
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "No se pudo analizar la foto de la cámara {Nombre}; la foto quedó guardada", nombre);
        }
    }

    public async Task<FotoCamaraDto?> ObtenerUltimaAsync(int? invernaderoId, CancellationToken ct = default) =>
        await db.FotosCamara.AsNoTracking().Where(x => x.InvernaderoId == invernaderoId)
            .OrderByDescending(x => x.FechaHora).ThenByDescending(x => x.Id)
            .Select(x => ADto(x))
            .FirstOrDefaultAsync(ct);

    public async Task<ImagenFoto?> ObtenerImagenAsync(int id, CancellationToken ct = default)
    {
        var foto = await db.FotosCamara.AsNoTracking().FirstOrDefaultAsync(x => x.Id == id, ct);
        if (foto is null)
            return null;
        var archivo = await almacen.LeerAsync(foto.BlobNombre, ct);
        return archivo is null
            ? null
            : new ImagenFoto(archivo.Contenido, foto.ContentType, DateTime.SpecifyKind(foto.FechaHora, DateTimeKind.Utc));
    }

    private static FotoCamaraDto ADto(FotoCamara x) => new()
    {
        Id = x.Id,
        InvernaderoId = x.InvernaderoId,
        FechaHora = DateTime.SpecifyKind(x.FechaHora, DateTimeKind.Utc),
        Bytes = x.Bytes
    };
}
