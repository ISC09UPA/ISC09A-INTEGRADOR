using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Application.Interfaces;

/// <summary>Bitácora de comandos (tabla BitacoraComandos).</summary>
public interface IBitacoraComandos
{
    Task RegistrarAsync(BitacoraComando entrada, CancellationToken ct = default);

    /// <summary>Fechas (UTC) de los riegos manuales ejecutados desde <paramref name="desde"/>, más viejo primero.</summary>
    Task<IReadOnlyList<DateTime>> RiegosManualesDesdeAsync(DateTime desde, CancellationToken ct = default);

    /// <summary>Fecha (UTC) de la última vez que <paramref name="accion"/> se ejecutó bien desde <paramref name="desde"/>, o null.</summary>
    Task<DateTime?> UltimoOkDesdeAsync(string accion, DateTime desde, CancellationToken ct = default);

    /// <summary>true si el último paro de emergencia es posterior al último "reanudar" (modo_auto activo=true).</summary>
    Task<bool> ParoActivoAsync(CancellationToken ct = default);

    Task<PaginaDto<BitacoraComandoDto>> ListarAsync(FiltroBitacoraDto filtro, CancellationToken ct = default);
}
