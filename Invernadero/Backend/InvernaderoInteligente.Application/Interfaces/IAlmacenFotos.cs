namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>
/// Dónde se guardan las imágenes de las fotos (cámara de la Raspberry y teléfono): Azure Blob Storage
/// en producción (contenedor privado, identidad administrada) o una carpeta local en desarrollo.
/// En la base solo queda el nombre del archivo.
/// </summary>
public interface IAlmacenFotos
{
    /// <summary>Guarda la imagen. Lanza AlmacenFotosNoDisponibleException si no se pudo.</summary>
    Task GuardarAsync(string nombre, byte[] contenido, string contentType, CancellationToken ct = default);

    /// <summary>La imagen, o null si ya no existe (por ejemplo, la borró la limpieza).</summary>
    Task<ArchivoFoto?> LeerAsync(string nombre, CancellationToken ct = default);

    /// <summary>Borra las imágenes guardadas antes de <paramref name="limite"/>. Devuelve cuántas borró.</summary>
    Task<int> BorrarAnterioresAsync(DateTimeOffset limite, CancellationToken ct = default);
}

public sealed record ArchivoFoto(byte[] Contenido, string ContentType);

/// <summary>Nombres de archivo generados por el servidor: {origen}/{año}/{mes}/{fecha}-{guid}.jpg</summary>
public static class NombresFoto
{
    public const string Camara = "camara";
    public const string App = "app";

    public static string Nuevo(string origen, DateTime fechaUtc, string contentType) =>
        $"{origen}/{fechaUtc:yyyy}/{fechaUtc:MM}/{fechaUtc:yyyyMMdd'T'HHmmss}-{Guid.NewGuid():N}" +
        (contentType == "image/png" ? ".png" : ".jpg");

    /// <summary>Fecha (UTC) con la que se generó el nombre; null si no tiene el formato.</summary>
    public static DateTime? FechaDe(string nombre)
    {
        var archivo = Path.GetFileNameWithoutExtension(nombre);
        return archivo.Length >= 15 && DateTime.TryParseExact(archivo[..15], "yyyyMMdd'T'HHmmss",
            System.Globalization.CultureInfo.InvariantCulture,
            System.Globalization.DateTimeStyles.AdjustToUniversal | System.Globalization.DateTimeStyles.AssumeUniversal,
            out var fecha)
            ? fecha
            : null;
    }

    /// <summary>"image/jpeg" o "image/png" según los primeros bytes (no la extensión); null si no es ninguna.</summary>
    public static string? TipoImagen(ReadOnlySpan<byte> datos) =>
        datos.Length >= 3 && datos[0] == 0xFF && datos[1] == 0xD8 && datos[2] == 0xFF ? "image/jpeg"
        : datos.Length >= 8 && datos[..8].SequenceEqual(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A })
            ? "image/png"
            : null;
}
