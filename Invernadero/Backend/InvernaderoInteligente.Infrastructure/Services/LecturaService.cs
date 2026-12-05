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
    private readonly TimeProvider _tiempo;
    private readonly LecturasOpciones _opciones;

    public LecturaService(ILecturaDao dao, IAlertaService alertas, TimeProvider tiempo, LecturasOpciones opciones)
    {
        _dao = dao;
        _alertas = alertas;
        _tiempo = tiempo;
        _opciones = opciones;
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

    public async Task<IReadOnlyList<LecturaActualDto>> ObtenerActualesAsync(
        FiltroLecturasActualesDto filtro,
        CancellationToken ct = default)
    {
        var lecturas = await _dao.ObtenerActualesAsync(filtro, ct);
        var ahora = _tiempo.GetUtcNow().UtcDateTime;

        return lecturas.Select(l =>
        {
            var dto = l.ToDto();
            // Una lectura "del futuro" (reloj de la Raspberry adelantado) cuenta como recién tomada
            var antiguedad = ahora - DateTime.SpecifyKind(l.FechaHora, DateTimeKind.Utc);
            if (antiguedad < TimeSpan.Zero)
                antiguedad = TimeSpan.Zero;
            return new LecturaActualDto
            {
                Id = dto.Id,
                SensorId = dto.SensorId,
                Tipo = dto.Tipo,
                Valor = dto.Valor,
                Unidad = dto.Unidad,
                InvernaderoId = dto.InvernaderoId,
                FechaHora = dto.FechaHora,
                AntiguedadSegundos = (int)Math.Min(int.MaxValue, Math.Floor(antiguedad.TotalSeconds)),
                Vigente = antiguedad <= _opciones.Vigencia,
                MinutosVigencia = (int)_opciones.Vigencia.TotalMinutes
            };
        }).ToList();
    }

    private static string MensajeDuplicado(LecturaSensor l) =>
        $"Ya existe una lectura del sensor '{l.SensorId}' ({l.Tipo}) en {l.FechaHora:O}.";

    public Task<IReadOnlyList<ResumenDiarioDto>> ObtenerResumenDiarioAsync(
        FiltroResumenDiarioDto filtro,
        CancellationToken ct = default) =>
        _dao.ObtenerResumenDiarioAsync(filtro, ct);
}
