using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;

namespace InvernaderoInteligente.Infrastructure.Services;

public sealed class BitacoraComandosService(InvernaderoDbContext db) : IBitacoraComandos
{
    /// <summary>Así se guarda "reanudar" (modo_auto con activo=true) en Parametros.</summary>
    public const string ParametrosReanudar = "activo=true";

    public async Task RegistrarAsync(BitacoraComando entrada, CancellationToken ct = default)
    {
        entrada.Usuario = Recortar(entrada.Usuario, 80);
        entrada.Parametros = Recortar(entrada.Parametros, 200);
        entrada.Mensaje = Recortar(entrada.Mensaje, 300);
        db.BitacoraComandos.Add(entrada);
        await db.SaveChangesAsync(ct);
    }

    public async Task<IReadOnlyList<DateTime>> RiegosManualesDesdeAsync(DateTime desde, CancellationToken ct = default) =>
        await db.BitacoraComandos.AsNoTracking()
            .Where(b => b.Accion == "regar" && b.Resultado == ResultadosComando.Ok && b.FechaHora >= desde)
            .OrderBy(b => b.FechaHora)
            .Select(b => b.FechaHora)
            .ToListAsync(ct);

    public async Task<DateTime?> UltimoOkDesdeAsync(string accion, DateTime desde, CancellationToken ct = default) =>
        await db.BitacoraComandos.AsNoTracking()
            .Where(b => b.Accion == accion && b.Resultado == ResultadosComando.Ok && b.FechaHora >= desde)
            .OrderByDescending(b => b.FechaHora)
            .Select(b => (DateTime?)b.FechaHora)
            .FirstOrDefaultAsync(ct);

    public async Task<bool> ParoActivoAsync(CancellationToken ct = default)
    {
        var ultimo = await db.BitacoraComandos.AsNoTracking()
            .Where(b => b.Resultado == ResultadosComando.Ok &&
                        (b.Accion == "paro_emergencia" ||
                         (b.Accion == "modo_auto" && b.Parametros == ParametrosReanudar)))
            .OrderByDescending(b => b.FechaHora).ThenByDescending(b => b.Id)
            .Select(b => b.Accion)
            .FirstOrDefaultAsync(ct);
        return ultimo == "paro_emergencia";
    }

    public async Task<PaginaDto<BitacoraComandoDto>> ListarAsync(FiltroBitacoraDto filtro, CancellationToken ct = default)
    {
        var consulta = db.BitacoraComandos.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(filtro.Accion))
            consulta = consulta.Where(b => b.Accion == filtro.Accion);
        if (!string.IsNullOrWhiteSpace(filtro.Resultado))
            consulta = consulta.Where(b => b.Resultado == filtro.Resultado);

        var total = await consulta.CountAsync(ct);
        var elementos = await consulta
            .OrderByDescending(b => b.FechaHora).ThenByDescending(b => b.Id)
            .Skip((filtro.Pagina - 1) * filtro.Tamano)
            .Take(filtro.Tamano)
            .ToListAsync(ct);

        return new PaginaDto<BitacoraComandoDto>
        {
            Pagina = filtro.Pagina,
            Tamano = filtro.Tamano,
            Total = total,
            Elementos = elementos.Select(b => new BitacoraComandoDto
            {
                Id = b.Id,
                FechaHora = DateTime.SpecifyKind(b.FechaHora, DateTimeKind.Utc),
                UsuarioId = b.UsuarioId,
                Usuario = b.Usuario,
                Rol = b.Rol,
                Accion = b.Accion,
                Parametros = b.Parametros,
                Origen = b.Origen,
                Resultado = b.Resultado,
                Status = b.Status,
                Mensaje = b.Mensaje
            }).ToList()
        };
    }

    private static string? Recortar(string? texto, int max) =>
        texto is { Length: > 0 } t && t.Length > max ? t[..max] : texto;
}
