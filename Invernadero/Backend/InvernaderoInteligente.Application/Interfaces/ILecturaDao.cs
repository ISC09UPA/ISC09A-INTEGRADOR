using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Application.Interfaces;

public interface ILecturaDao
{
    Task<bool> ExisteAsync(string sensorId, string tipo, DateTime fechaHora, CancellationToken ct = default);
    Task AgregarAsync(LecturaSensor lectura, CancellationToken ct = default);
    Task<IReadOnlyList<LecturaSensor>> ObtenerAsync(FiltroLecturasDto filtro, CancellationToken ct = default);
    Task<IReadOnlyList<LecturaSensor>> ObtenerParaExportacionAsync(
        FiltroExportacionLecturasDto filtro,
        CancellationToken ct = default);
    Task<LecturaSensor?> ObtenerPorIdAsync(int id, CancellationToken ct = default);

    /// <summary>Lectura más reciente de un tipo (ej. "humedad_suelo"), o null si no hay.</summary>
    Task<LecturaSensor?> ObtenerUltimaAsync(string tipo, int? invernaderoId, CancellationToken ct = default);

    /// <summary>La lectura más reciente de cada tipo (una fila por tipo).</summary>
    Task<IReadOnlyList<LecturaSensor>> ObtenerActualesAsync(FiltroLecturasActualesDto filtro, CancellationToken ct = default);

    /// <summary>Promedio, mínimo y máximo por día local y tipo.</summary>
    Task<IReadOnlyList<ResumenDiarioDto>> ObtenerResumenDiarioAsync(FiltroResumenDiarioDto filtro, CancellationToken ct = default);
}
