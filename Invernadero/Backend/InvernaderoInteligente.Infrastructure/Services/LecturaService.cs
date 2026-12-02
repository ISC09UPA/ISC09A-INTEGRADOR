using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Exceptions;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Application.Mappings;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Infrastructure.Services;

public class LecturaService : ILecturaService
{
    private readonly ILecturaDao _dao;
    private readonly IAlertaService _alertas;

    public LecturaService(ILecturaDao dao, IAlertaService alertas)
    {
        _dao = dao;
        _alertas = alertas;
    }

    public async Task<LecturaDto> CrearAsync(CrearLecturaDto dto, CancellationToken ct = default)
    {
        var lectura = dto.ToEntity();

        var existe = await _dao.ExisteAsync(lectura.SensorId, lectura.Tipo, lectura.FechaHora, ct);

        if (existe)
            throw new RegistroDuplicadoException(MensajeDuplicado(lectura));

        await _dao.AgregarAsync(lectura, ct);

        // Reglas de alertas (sin agua, humedad baja, temperatura alta, riego realizado)
        await _alertas.EvaluarLecturaAsync(lectura, ct);

        return lectura.ToDto();
    }

    public async Task<IReadOnlyList<LecturaDto>> ObtenerAsync(FiltroLecturasDto filtro, CancellationToken ct = default)
    {
        var lecturas = await _dao.ObtenerAsync(filtro, ct);

        return lecturas.Select(lectura => lectura.ToDto()).ToList();
    }

    public async Task<IReadOnlyList<LecturaDto>> ObtenerParaExportacionAsync(
        FiltroExportacionLecturasDto filtro,
        CancellationToken ct = default)
    {
        var lecturas = await _dao.ObtenerParaExportacionAsync(filtro, ct);

        return lecturas.Select(lectura => lectura.ToDto()).ToList();
    }

    public async Task<LecturaDto?> ObtenerPorIdAsync(int id, CancellationToken ct = default)
    {
        var lectura = await _dao.ObtenerPorIdAsync(id, ct);
        return lectura?.ToDto();
    }

    public async Task<IReadOnlyList<LecturaDto>> ObtenerActualesAsync(
        FiltroLecturasActualesDto filtro,
        CancellationToken ct = default)
    {
        var lecturas = await _dao.ObtenerActualesAsync(filtro, ct);

        return lecturas.Select(lectura => lectura.ToDto()).ToList();
    }

    private static string MensajeDuplicado(LecturaSensor l) =>
        $"Ya existe una lectura del sensor '{l.SensorId}' ({l.Tipo}) en {l.FechaHora:O}.";

    public Task<IReadOnlyList<ResumenDiarioDto>> ObtenerResumenDiarioAsync(
        FiltroResumenDiarioDto filtro,
        CancellationToken ct = default) =>
        _dao.ObtenerResumenDiarioAsync(filtro, ct);
}
