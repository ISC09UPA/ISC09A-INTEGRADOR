using Azure;
using Azure.Storage;
using Azure.Storage.Blobs;
using Azure.Storage.Blobs.Models;
using Azure.Storage.Sas;
using LockerSmart.Application.Interfaces;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace LockerSmart.Infrastructure.Services;

public sealed class AzureBlobStorageService : IBlobStorageService
{
    private readonly BlobContainerClient _container;
    private readonly StorageSharedKeyCredential _credential;
    private readonly string _accountName;
    private readonly ILogger<AzureBlobStorageService> _logger;

    public AzureBlobStorageService(
        IConfiguration configuration,
        ILogger<AzureBlobStorageService> logger)
    {
        _logger = logger;

        var connectionString = configuration["AzureBlobStorage:ConnectionString"]
            ?? throw new InvalidOperationException("Falta AzureBlobStorage:ConnectionString.");

        var values = connectionString.Split(';')
            .Where(x => x.Contains('='))
            .Select(x => x.Split('=', 2))
            .ToDictionary(x => x[0], x => x[1], StringComparer.OrdinalIgnoreCase);

        if (!values.TryGetValue("AccountName", out var accountName) ||
            !values.TryGetValue("AccountKey", out var accountKey))
            throw new InvalidOperationException("La cadena de Blob Storage debe incluir AccountName y AccountKey.");

        _accountName = accountName;
        _credential = new StorageSharedKeyCredential(_accountName, accountKey);
        var serviceClient = new BlobServiceClient(connectionString);
        var containerName = configuration["AzureBlobStorage:ContainerName"] ?? "fotos-usuarios";
        _container = serviceClient.GetBlobContainerClient(containerName);

        try
        {
            _container.CreateIfNotExists(PublicAccessType.None);
        }
        catch (RequestFailedException ex)
        {
            _logger.LogError(
                ex,
                "Blob: fallo al inicializar contenedor. Operacion=CreateIfNotExists Contenedor={Contenedor} HttpStatus={HttpStatus} ErrorCode={ErrorCode}",
                containerName,
                ex.Status,
                ex.ErrorCode);
            throw;
        }
    }

    public async Task<string> UploadAsync(
        Stream content,
        string contentType,
        CancellationToken cancellationToken = default)
    {
        if (content is null || !content.CanRead)
            throw new ArgumentException("El contenido de la imagen no es válido.");

        var extension = contentType switch
        {
            "image/jpeg" => ".jpg",
            "image/png" => ".png",
            _ => throw new ArgumentException("Solo se permiten imágenes JPG o PNG.")
        };

        var blobName = $"usuarios/{Guid.NewGuid():N}{extension}";
        var blob = _container.GetBlobClient(blobName);

        try
        {
            await blob.UploadAsync(content, new BlobUploadOptions
            {
                HttpHeaders = new BlobHttpHeaders
                {
                    ContentType = contentType
                }
            }, cancellationToken);
        }
        catch (RequestFailedException ex)
        {
            _logger.LogError(
                ex,
                "Blob: fallo al subir fotografía. Operacion=Upload Contenedor={Contenedor} Blob={Blob} HttpStatus={HttpStatus} ErrorCode={ErrorCode}",
                _container.Name,
                blobName,
                ex.Status,
                ex.ErrorCode);
            throw;
        }

        return blobName;
    }

    public async Task<string> CreateReadSasUrlAsync(
        string blobName,
        TimeSpan validity,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(blobName) ||
            !blobName.StartsWith("usuarios/", StringComparison.Ordinal) ||
            blobName.Contains(".."))
            throw new ArgumentException("Referencia de fotografía no válida.");

        if (validity <= TimeSpan.Zero || validity > TimeSpan.FromMinutes(10))
            throw new ArgumentOutOfRangeException(
                nameof(validity), "La vigencia máxima permitida es de 10 minutos.");

        var blob = _container.GetBlobClient(blobName);

        try
        {
            if (!await blob.ExistsAsync(cancellationToken))
            {
                _logger.LogWarning(
                    "Blob: la fotografía no existe. Operacion=Exists Contenedor={Contenedor} Blob={Blob}",
                    _container.Name,
                    blobName);
                throw new FileNotFoundException("La fotografía no existe en Blob Storage.");
            }
        }
        catch (RequestFailedException ex)
        {
            _logger.LogError(
                ex,
                "Blob: fallo al verificar fotografía para SAS. Operacion=Exists Contenedor={Contenedor} Blob={Blob} HttpStatus={HttpStatus} ErrorCode={ErrorCode}",
                _container.Name,
                blobName,
                ex.Status,
                ex.ErrorCode);
            throw;
        }

        var builder = new BlobSasBuilder
        {
            BlobContainerName = _container.Name,
            BlobName = blobName,
            Resource = "b",
            ExpiresOn = DateTimeOffset.UtcNow.Add(validity)
        };

        builder.SetPermissions(BlobSasPermissions.Read);

        var sasUrl = blob.GenerateSasUri(builder).ToString();
        _logger.LogInformation(
            "Blob: SAS de lectura generada. Contenedor={Contenedor} Blob={Blob} VigenciaMinutos={VigenciaMinutos}",
            _container.Name,
            blobName,
            validity.TotalMinutes);

        return sasUrl;
    }

    public async Task DeleteAsync(
        string blobName,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(blobName) ||
            !blobName.StartsWith("usuarios/", StringComparison.Ordinal) ||
            blobName.Contains(".."))
            throw new ArgumentException("Referencia de fotografía no válida.");

        var blob = _container.GetBlobClient(blobName);

        try
        {
            await blob.DeleteIfExistsAsync(cancellationToken: cancellationToken);
            _logger.LogInformation(
                "Blob: fotografía eliminada. Operacion=Delete Contenedor={Contenedor} Blob={Blob}",
                _container.Name,
                blobName);
        }
        catch (RequestFailedException ex)
        {
            _logger.LogError(
                ex,
                "Blob: fallo al eliminar fotografía. Operacion=Delete Contenedor={Contenedor} Blob={Blob} HttpStatus={HttpStatus} ErrorCode={ErrorCode}",
                _container.Name,
                blobName,
                ex.Status,
                ex.ErrorCode);
            throw;
        }
    }
}
