using Azure;
using Azure.Core;
using Azure.Identity;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// App settings Fotos__* (sin llaves: la API entra a Blob con su identidad administrada).
/// </summary>
public sealed class FotosOpciones
{
    /// <summary>https://{cuenta}.blob.core.windows.net. Vacío = sin Blob (en desarrollo, carpeta local).</summary>
    public string? BlobUrl { get; set; }

    /// <summary>Contenedor privado.</summary>
    public string Contenedor { get; set; } = "fotos";

    /// <summary>Solo si la API usa una identidad administrada asignada por el usuario (su client id).</summary>
    public string? ClientId { get; set; }

    /// <summary>Días que se guardan las fotos (Blob y base); las más viejas se borran una vez al día.</summary>
    public int DiasRetencion { get; set; } = 30;

    /// <summary>Solo en desarrollo, sin BlobUrl: carpeta donde se guardan las fotos.</summary>
    public string? CarpetaLocal { get; set; }

    public bool BlobConfigurado => !string.IsNullOrWhiteSpace(BlobUrl);
}

/// <summary>Azure Blob Storage con identidad administrada (DefaultAzureCredential: en App Service usa la de la API).</summary>
public sealed class BlobAlmacenFotos : IAlmacenFotos
{
    private readonly BlobContainerClient _contenedor;
    private readonly ILogger<BlobAlmacenFotos> _logger;

    public BlobAlmacenFotos(FotosOpciones opciones, ILogger<BlobAlmacenFotos> logger, TokenCredential? credencial = null,
        BlobClientOptions? opcionesCliente = null)
    {
        credencial ??= new DefaultAzureCredential(new DefaultAzureCredentialOptions
        {
            ManagedIdentityClientId = string.IsNullOrWhiteSpace(opciones.ClientId) ? null : opciones.ClientId
        });
        var servicio = new BlobServiceClient(new Uri(opciones.BlobUrl!), credencial, opcionesCliente);
        _contenedor = servicio.GetBlobContainerClient(opciones.Contenedor);
        _logger = logger;
    }

    public async Task GuardarAsync(string nombre, byte[] contenido, string contentType, CancellationToken ct = default)
    {
        try
        {
            await _contenedor.GetBlobClient(nombre).UploadAsync(new BinaryData(contenido),
                new BlobUploadOptions { HttpHeaders = new BlobHttpHeaders { ContentType = contentType } }, ct);
        }
        catch (Exception ex) when (ex is RequestFailedException or AuthenticationFailedException)
        {
            _logger.LogError(ex, "No se pudo subir la foto {Nombre} a Blob", nombre);
            throw new AlmacenFotosNoDisponibleException("No se pudo guardar la foto en Blob Storage.", ex);
        }
    }

    public async Task<ArchivoFoto?> LeerAsync(string nombre, CancellationToken ct = default)
    {
        try
        {
            var respuesta = await _contenedor.GetBlobClient(nombre).DownloadContentAsync(ct);
            return new ArchivoFoto(respuesta.Value.Content.ToArray(),
                respuesta.Value.Details.ContentType ?? "image/jpeg");
        }
        catch (RequestFailedException ex) when (ex.Status == 404)
        {
            return null;
        }
        catch (Exception ex) when (ex is RequestFailedException or AuthenticationFailedException)
        {
            _logger.LogError(ex, "No se pudo leer la foto {Nombre} de Blob", nombre);
            throw new AlmacenFotosNoDisponibleException("No se pudo leer la foto de Blob Storage.", ex);
        }
    }

    public async Task<int> BorrarAnterioresAsync(DateTimeOffset limite, CancellationToken ct = default)
    {
        var borradas = 0;
        await foreach (var blob in _contenedor.GetBlobsAsync(cancellationToken: ct))
        {
            if (blob.Properties.CreatedOn is { } creado && creado < limite)
            {
                await _contenedor.DeleteBlobIfExistsAsync(blob.Name, cancellationToken: ct);
                borradas++;
            }
        }
        return borradas;
    }
}

/// <summary>Desarrollo local sin Blob: las fotos van a una carpeta.</summary>
public sealed class CarpetaAlmacenFotos(string carpeta) : IAlmacenFotos
{
    private string Ruta(string nombre)
    {
        // El nombre lo genera el servidor, pero igual no se deja salir de la carpeta
        var ruta = Path.GetFullPath(Path.Combine(carpeta, nombre));
        if (!ruta.StartsWith(Path.GetFullPath(carpeta) + Path.DirectorySeparatorChar, StringComparison.Ordinal))
            throw new ArgumentException("Nombre de foto inválido.", nameof(nombre));
        return ruta;
    }

    public async Task GuardarAsync(string nombre, byte[] contenido, string contentType, CancellationToken ct = default)
    {
        var ruta = Ruta(nombre);
        Directory.CreateDirectory(Path.GetDirectoryName(ruta)!);
        await File.WriteAllBytesAsync(ruta, contenido, ct);
    }

    public async Task<ArchivoFoto?> LeerAsync(string nombre, CancellationToken ct = default)
    {
        var ruta = Ruta(nombre);
        if (!File.Exists(ruta))
            return null;
        var contenido = await File.ReadAllBytesAsync(ruta, ct);
        return new ArchivoFoto(contenido, NombresFoto.TipoImagen(contenido) ?? "image/jpeg");
    }

    public Task<int> BorrarAnterioresAsync(DateTimeOffset limite, CancellationToken ct = default)
    {
        if (!Directory.Exists(carpeta))
            return Task.FromResult(0);
        var borradas = 0;
        foreach (var archivo in Directory.EnumerateFiles(carpeta, "*", SearchOption.AllDirectories))
        {
            // La fecha del nombre (la puso el servidor); si no tiene, la del archivo
            var fecha = NombresFoto.FechaDe(archivo) ?? File.GetLastWriteTimeUtc(archivo);
            if (fecha < limite.UtcDateTime)
            {
                File.Delete(archivo);
                borradas++;
            }
        }
        return Task.FromResult(borradas);
    }
}

/// <summary>Producción sin Fotos__BlobUrl: no hay dónde guardar (503 al subir; las fotos viejas no se encuentran).</summary>
public sealed class SinAlmacenFotos : IAlmacenFotos
{
    public Task GuardarAsync(string nombre, byte[] contenido, string contentType, CancellationToken ct = default) =>
        throw new AlmacenFotosNoDisponibleException("El almacenamiento de fotos no está configurado (falta Fotos__BlobUrl).");

    public Task<ArchivoFoto?> LeerAsync(string nombre, CancellationToken ct = default) => Task.FromResult<ArchivoFoto?>(null);

    public Task<int> BorrarAnterioresAsync(DateTimeOffset limite, CancellationToken ct = default) => Task.FromResult(0);
}
