using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// Borra las fotos de más de Fotos__DiasRetencion días (30): los archivos en Blob, las filas de FotosCamara
/// y la referencia en Diagnosticos (el diagnóstico se conserva, sin foto).
/// </summary>
public sealed class LimpiezaFotosService(
    InvernaderoDbContext db,
    IAlmacenFotos almacen,
    FotosOpciones opciones,
    TimeProvider tiempo)
{
    public sealed record Resultado(int Archivos, int FotosCamara, int DiagnosticosSinFoto);

    public async Task<Resultado> LimpiarAsync(CancellationToken ct = default)
    {
        var dias = Math.Max(1, opciones.DiasRetencion);
        var limite = tiempo.GetUtcNow().AddDays(-dias);
        var limiteFecha = limite.UtcDateTime;

        var archivos = await almacen.BorrarAnterioresAsync(limite, ct);
        var fotos = await db.FotosCamara.Where(f => f.FechaHora < limiteFecha).ExecuteDeleteAsync(ct);
        var diagnosticos = await db.Diagnosticos
            .Where(d => d.FotoBlob != null && d.FechaHora < limiteFecha)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.FotoBlob, (string?)null), ct);
        return new Resultado(archivos, fotos, diagnosticos);
    }
}
