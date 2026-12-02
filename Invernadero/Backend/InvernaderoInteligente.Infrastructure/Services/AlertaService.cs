using System.Globalization;
using System.Threading.Channels;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;
using InvernaderoInteligente.Domain.Entities;
using InvernaderoInteligente.Infrastructure.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>Umbrales de las alertas (app settings Alertas__*; los valores por defecto son los del plan).</summary>
public sealed class AlertaOpciones
{
    public double NivelMinimoPct { get; set; } = 10;
    public double HumedadMinimaPct { get; set; } = 30;
    public double TemperaturaMaximaC { get; set; } = 32;
    public int MinutosSinDatos { get; set; } = 5;
    public int MinutosSinDuplicar { get; set; } = 30;

    /// <summary>Lecturas más viejas que esto (respaldo que llega tarde) no generan alertas.</summary>
    public int MinutosLecturaReciente { get; set; } = 10;
}

/// <summary>Cola en memoria: el guardado de lecturas no espera al correo ni al push.</summary>
public sealed class ColaAlertas
{
    private readonly Channel<int> _canal = Channel.CreateUnbounded<int>();
    public ChannelReader<int> Lector => _canal.Reader;
    public void Encolar(int alertaId) => _canal.Writer.TryWrite(alertaId);
}

public sealed class AlertaService(
    InvernaderoDbContext db,
    ColaAlertas cola,
    AlertaOpciones opciones,
    ILogger<AlertaService> logger) : IAlertaService
{
    public async Task EvaluarLecturaAsync(LecturaSensor lectura, CancellationToken ct = default)
    {
        try
        {
            if (DateTime.UtcNow - Utc(lectura.FechaHora) > TimeSpan.FromMinutes(opciones.MinutosLecturaReciente))
                return;

            var v = lectura.Valor;
            switch (lectura.Tipo)
            {
                case "nivel_deposito" when v < opciones.NivelMinimoPct:
                    await CrearAsync(lectura.InvernaderoId, "deposito_vacio", "critica", "Sin agua en el depósito",
                        $"El depósito está al {v:0} % (mínimo {opciones.NivelMinimoPct:0} %). Rellénalo: la bomba no regará.", v, ct);
                    break;
                case "flotador_vacio" when v >= 1:
                    await CrearAsync(lectura.InvernaderoId, "deposito_vacio", "critica", "Sin agua en el depósito",
                        "El sensor de nivel indica que el depósito está vacío. Rellénalo: la bomba no regará.", null, ct);
                    break;
                case "humedad_suelo" when v < opciones.HumedadMinimaPct:
                    await CrearAsync(lectura.InvernaderoId, "estres_hidrico", "advertencia", "Humedad del suelo baja",
                        $"La humedad del suelo bajó a {v:0} % (mínimo {opciones.HumedadMinimaPct:0} %).", v, ct);
                    break;
                case "temperatura" when v > opciones.TemperaturaMaximaC:
                    await CrearAsync(lectura.InvernaderoId, "temperatura_alta", "advertencia", "Temperatura alta",
                        $"El invernadero está a {v.ToString("0.0", CultureInfo.InvariantCulture)} °C " +
                        $"(máximo {opciones.TemperaturaMaximaC:0} °C).", v, ct);
                    break;
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // Una falla en las alertas nunca debe impedir que se guarde la lectura
            logger.LogError(ex, "No se pudo evaluar la alerta de la lectura {Tipo}", lectura.Tipo);
        }
    }

    public async Task EvaluarRiegoAsync(Riego riego, CancellationToken ct = default)
    {
        try
        {
            if (DateTime.UtcNow - Utc(riego.FechaHoraInicio) > TimeSpan.FromMinutes(opciones.MinutosSinDuplicar))
                return;
            var agua = riego.VolumenMl is null ? "" : $"{riego.VolumenMl:0} mL en ";
            await CrearAsync(riego.InvernaderoId, "riego_realizado", "info", "Riego realizado",
                $"Riego {riego.Origen}: {agua}{riego.DuracionSegundos} s{(riego.Zona is null ? "" : $" · {riego.Zona}")}.",
                riego.VolumenMl, ct, sinDuplicados: false);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "No se pudo crear la alerta del riego");
        }
    }

    public async Task RevisarSinDatosAsync(CancellationToken ct = default)
    {
        var ultima = await db.Lecturas.AsNoTracking()
            .OrderByDescending(l => l.FechaHora)
            .Select(l => new { l.FechaHora, l.InvernaderoId })
            .FirstOrDefaultAsync(ct);
        if (ultima is null)
            return; // nunca ha mandado datos: no hay nada que vigilar

        var fecha = Utc(ultima.FechaHora);
        var minutos = (DateTime.UtcNow - fecha).TotalMinutes;
        if (minutos < opciones.MinutosSinDatos)
            return;

        // Una sola alerta por desconexión: si ya se avisó después de la última lectura, no se repite
        var yaAvisada = await db.Alertas.AnyAsync(
            a => a.Tipo == "dispositivo_desconectado" && a.FechaHora > fecha, ct);
        if (yaAvisada)
            return;

        await CrearAsync(ultima.InvernaderoId, "dispositivo_desconectado", "critica", "Raspberry sin datos",
            $"La Raspberry no manda lecturas desde hace {Math.Floor(minutos)} min. Revisa que esté encendida y con red.",
            null, ct, sinDuplicados: false);
    }

    public async Task<IReadOnlyList<AlertaDto>> ObtenerAsync(FiltroAlertasDto filtro, CancellationToken ct = default)
    {
        var query = db.Alertas.AsNoTracking();
        if (filtro.InvernaderoId.HasValue)
            query = query.Where(a => a.InvernaderoId == filtro.InvernaderoId || a.InvernaderoId == null);
        if (filtro.SoloNoLeidas)
            query = query.Where(a => !a.Leida);

        return await query
            .OrderByDescending(a => a.FechaHora)
            .Take(filtro.Limite)
            .Select(a => new AlertaDto
            {
                Id = a.Id,
                InvernaderoId = a.InvernaderoId,
                Tipo = a.Tipo,
                Nivel = a.Nivel,
                Titulo = a.Titulo,
                Mensaje = a.Mensaje,
                Valor = a.Valor,
                FechaHora = DateTime.SpecifyKind(a.FechaHora, DateTimeKind.Utc),
                Leida = a.Leida
            })
            .ToListAsync(ct);
    }

    public async Task<bool> MarcarLeidaAsync(int id, CancellationToken ct = default)
    {
        var alerta = await db.Alertas.FindAsync([id], ct);
        if (alerta is null)
            return false;
        alerta.Leida = true;
        await db.SaveChangesAsync(ct);
        return true;
    }

    public async Task<int> MarcarTodasLeidasAsync(int? invernaderoId, CancellationToken ct = default)
    {
        var query = db.Alertas.Where(a => !a.Leida);
        if (invernaderoId.HasValue)
            query = query.Where(a => a.InvernaderoId == invernaderoId || a.InvernaderoId == null);
        var alertas = await query.ToListAsync(ct);
        alertas.ForEach(a => a.Leida = true);
        await db.SaveChangesAsync(ct);
        return alertas.Count;
    }

    public async Task<IReadOnlyList<string>> TokensPushParaAlertasAsync(CancellationToken ct = default)
    {
        var correosActivos = db.Usuarios.Where(u => u.Activo).Select(u => u.Email);
        return await db.DispositivosPush
            .Where(d => d.Activo && d.Usuario != null && correosActivos.Contains(d.Usuario.ToLower()))
            .Select(d => d.Token)
            .ToListAsync(ct);
    }

    public async Task RegistrarPushTokenAsync(RegistrarPushTokenDto dto, CancellationToken ct = default)
    {
        var dispositivo = await db.DispositivosPush.FirstOrDefaultAsync(d => d.Token == dto.Token, ct);
        if (dispositivo is null)
        {
            dispositivo = new DispositivoPush { Token = dto.Token };
            db.DispositivosPush.Add(dispositivo);
        }
        dispositivo.Plataforma = dto.Plataforma;
        dispositivo.Usuario = dto.Usuario;
        dispositivo.Activo = dto.Activo;
        dispositivo.ActualizadoEn = DateTime.UtcNow;
        await db.SaveChangesAsync(ct);
    }

    private async Task CrearAsync(int? invernaderoId, string tipo, string nivel, string titulo, string mensaje,
        double? valor, CancellationToken ct, bool sinDuplicados = true)
    {
        if (sinDuplicados)
        {
            var desde = DateTime.UtcNow.AddMinutes(-opciones.MinutosSinDuplicar);
            var repetida = await db.Alertas.AnyAsync(
                a => a.Tipo == tipo && a.InvernaderoId == invernaderoId && a.FechaHora >= desde, ct);
            if (repetida)
                return;
        }

        var alerta = new Alerta
        {
            InvernaderoId = invernaderoId,
            Tipo = tipo,
            Nivel = nivel,
            Titulo = titulo,
            Mensaje = mensaje,
            Valor = valor
        };
        db.Alertas.Add(alerta);
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Alerta {Tipo} ({Nivel}) creada: {Mensaje}", tipo, nivel, mensaje);
        cola.Encolar(alerta.Id);
    }

    private static DateTime Utc(DateTime fecha) =>
        fecha.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(fecha, DateTimeKind.Utc) : fecha.ToUniversalTime();
}
