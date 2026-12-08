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

    /// <summary>Solo para "riego realizado": un riego más viejo que esto (respaldo que llega tarde) no avisa.</summary>
    public int MinutosSinDuplicar { get; set; } = 30;

    /// <summary>
    /// Margen para dar por terminado un episodio de nivel o humedad (puntos %): con mínimo 10 %, el depósito
    /// vuelve a la normalidad en 15 %. Evita que una lectura que baila junto al umbral mande alertas seguidas.
    /// </summary>
    public double HisteresisPct { get; set; } = 5;

    /// <summary>Igual para la temperatura (°C): con máximo 32 °C, se normaliza en 31 °C.</summary>
    public double HisteresisC { get; set; } = 1;

    /// <summary>
    /// Si hubo una lectura de nivel_deposito en estos minutos, el flotador en 0 no cierra "sin agua":
    /// lo decide el sensor de nivel con su margen (el flotador solo cierra cuando no hay sensor de nivel).
    /// </summary>
    public int MinutosSensorNivelReciente { get; set; } = 5;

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

/// <summary>
/// Alertas por episodio: sin agua, humedad baja, temperatura alta y Raspberry sin datos se avisan una vez cuando
/// empieza el problema; la alerta queda abierta (ResueltaEn = null) y no se repite hasta que el valor vuelve a la
/// normalidad (con un margen, ver <see cref="AlertaOpciones.HisteresisPct"/>) y luego falla otra vez.
/// Las leídas son por usuario (tabla AlertasLeidas).
/// </summary>
public sealed class AlertaService(
    InvernaderoDbContext db,
    ColaAlertas cola,
    AlertaOpciones opciones,
    TimeProvider tiempo,
    ILogger<AlertaService> logger) : IAlertaService
{
    private DateTime Ahora => tiempo.GetUtcNow().UtcDateTime;

    public async Task EvaluarLecturaAsync(LecturaSensor lectura, CancellationToken ct = default)
    {
        try
        {
            if (Ahora - Utc(lectura.FechaHora) > TimeSpan.FromMinutes(opciones.MinutosLecturaReciente))
                return;

            var v = lectura.Valor;
            var id = lectura.InvernaderoId;
            switch (lectura.Tipo)
            {
                case "nivel_deposito" when v < opciones.NivelMinimoPct:
                    await AbrirEpisodioAsync(id, "deposito_vacio", "critica", "Sin agua en el depósito",
                        $"El depósito está al {v:0} % (mínimo {opciones.NivelMinimoPct:0} %). Rellénalo: la bomba no regará.", v, ct);
                    break;
                case "nivel_deposito" when v >= opciones.NivelMinimoPct + opciones.HisteresisPct:
                    await CerrarEpisodioAsync(id, "deposito_vacio", ct);
                    break;
                case "flotador_vacio" when v >= 1:
                    await AbrirEpisodioAsync(id, "deposito_vacio", "critica", "Sin agua en el depósito",
                        "El sensor de nivel indica que el depósito está vacío. Rellénalo: la bomba no regará.", null, ct);
                    break;
                case "flotador_vacio" when !await HaySensorDeNivelAsync(id, lectura.FechaHora, ct):
                    await CerrarEpisodioAsync(id, "deposito_vacio", ct);
                    break;
                case "humedad_suelo" when v < opciones.HumedadMinimaPct:
                    await AbrirEpisodioAsync(id, "estres_hidrico", "advertencia", "Humedad del suelo baja",
                        $"La humedad del suelo bajó a {v:0} % (mínimo {opciones.HumedadMinimaPct:0} %).", v, ct);
                    break;
                case "humedad_suelo" when v >= opciones.HumedadMinimaPct + opciones.HisteresisPct:
                    await CerrarEpisodioAsync(id, "estres_hidrico", ct);
                    break;
                case "temperatura" when v > opciones.TemperaturaMaximaC:
                    await AbrirEpisodioAsync(id, "temperatura_alta", "advertencia", "Temperatura alta",
                        $"El invernadero está a {v.ToString("0.0", CultureInfo.InvariantCulture)} °C " +
                        $"(máximo {opciones.TemperaturaMaximaC:0} °C).", v, ct);
                    break;
                case "temperatura" when v <= opciones.TemperaturaMaximaC - opciones.HisteresisC:
                    await CerrarEpisodioAsync(id, "temperatura_alta", ct);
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
            if (Ahora - Utc(riego.FechaHoraInicio) > TimeSpan.FromMinutes(opciones.MinutosSinDuplicar))
                return;
            var agua = riego.VolumenMl is null ? "" : $"{riego.VolumenMl:0} mL en ";
            // Aviso instantáneo: cada riego es uno, nace resuelto (no abre episodio)
            await GuardarAsync(new Alerta
            {
                InvernaderoId = riego.InvernaderoId,
                Tipo = "riego_realizado",
                Nivel = "info",
                Titulo = "Riego realizado",
                Mensaje = $"Riego {riego.Origen}: {agua}{riego.DuracionSegundos} s{(riego.Zona is null ? "" : $" · {riego.Zona}")}.",
                Valor = riego.VolumenMl,
                FechaHora = Ahora,
                ResueltaEn = Ahora
            }, ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "No se pudo crear la alerta del riego");
        }
    }

    public async Task EvaluarDiagnosticoCamaraAsync(Diagnostico diagnostico, CancellationToken ct = default)
    {
        try
        {
            if (diagnostico.Nivel == "critico")
            {
                var certeza = diagnostico.ProbabilidadEstado is { } p ? $" ({p * 100:0} % de certeza)" : "";
                var mensaje = $"La cámara detectó {diagnostico.Estado?.ToLowerInvariant() ?? "un problema"}{certeza}. " +
                              diagnostico.Recomendacion;
                await AbrirEpisodioAsync(diagnostico.InvernaderoId, "enfermedad_detectada", "critica",
                    "Posible enfermedad en la planta", mensaje.Length > 400 ? mensaje[..400] : mensaje,
                    diagnostico.ProbabilidadEstado, ct);
            }
            else if (DiagnosticoService.EsSana(diagnostico.Estado, diagnostico.ProbabilidadEstado))
            {
                await CerrarEpisodioAsync(diagnostico.InvernaderoId, "enfermedad_detectada", ct);
            }
            // "atencion" o "sin_datos" (IA poco segura): el episodio sigue como esté
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "No se pudo evaluar la alerta del diagnóstico {Id}", diagnostico.Id);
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
        var minutos = (Ahora - fecha).TotalMinutes;
        if (minutos < opciones.MinutosSinDatos)
        {
            // Volvieron los datos: termina el episodio de desconexión
            await CerrarEpisodioAsync(ultima.InvernaderoId, "dispositivo_desconectado", ct);
            return;
        }

        await AbrirEpisodioAsync(ultima.InvernaderoId, "dispositivo_desconectado", "critica", "Raspberry sin datos",
            $"La Raspberry no manda lecturas desde hace {Math.Floor(minutos)} min. Revisa que esté encendida y con red.",
            null, ct);
    }

    public async Task<IReadOnlyList<AlertaDto>> ObtenerAsync(FiltroAlertasDto filtro, int usuarioId, CancellationToken ct = default)
    {
        var query = db.Alertas.AsNoTracking();
        if (filtro.InvernaderoId.HasValue)
            query = query.Where(a => a.InvernaderoId == filtro.InvernaderoId || a.InvernaderoId == null);
        var leidas = db.AlertasLeidas.Where(l => l.UsuarioId == usuarioId);
        if (filtro.SoloNoLeidas)
            query = query.Where(a => !leidas.Any(l => l.AlertaId == a.Id));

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
                Leida = leidas.Any(l => l.AlertaId == a.Id),
                Activa = a.ResueltaEn == null
            })
            .ToListAsync(ct);
    }

    public async Task<bool> MarcarLeidaAsync(int id, int usuarioId, CancellationToken ct = default)
    {
        if (!await db.Alertas.AnyAsync(a => a.Id == id, ct))
            return false;
        if (!await db.AlertasLeidas.AnyAsync(l => l.UsuarioId == usuarioId && l.AlertaId == id, ct))
        {
            db.AlertasLeidas.Add(new AlertaLeida { UsuarioId = usuarioId, AlertaId = id, LeidaEn = Ahora });
            try
            {
                await db.SaveChangesAsync(ct);
            }
            catch (DbUpdateException ex) when (Data.ErroresBd.EsDuplicado(ex))
            {
                // Dos toques al mismo tiempo: ya quedó leída
            }
        }
        return true;
    }

    public async Task<int> MarcarTodasLeidasAsync(int? invernaderoId, int usuarioId, CancellationToken ct = default)
    {
        var query = db.Alertas.Where(a => !db.AlertasLeidas.Any(l => l.UsuarioId == usuarioId && l.AlertaId == a.Id));
        if (invernaderoId.HasValue)
            query = query.Where(a => a.InvernaderoId == invernaderoId || a.InvernaderoId == null);
        var ids = await query.Select(a => a.Id).ToListAsync(ct);
        db.AlertasLeidas.AddRange(ids.Select(id => new AlertaLeida { UsuarioId = usuarioId, AlertaId = id, LeidaEn = Ahora }));
        await db.SaveChangesAsync(ct);
        return ids.Count;
    }

    public Task DesactivarPushTokenAsync(string token, CancellationToken ct = default) =>
        db.DispositivosPush.Where(d => d.Token == token)
            .ExecuteUpdateAsync(s => s.SetProperty(d => d.Activo, false).SetProperty(d => d.ActualizadoEn, Ahora), ct);

    public async Task RegistrarPushTokenAsync(RegistrarPushTokenDto dto, int usuarioId, CancellationToken ct = default)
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
        dispositivo.UsuarioId = usuarioId; // si el teléfono cambia de cuenta, pasa a la nueva
        dispositivo.ActualizadoEn = Ahora;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Crea la alerta solo si no hay un episodio abierto de ese tipo en ese invernadero.</summary>
    private async Task AbrirEpisodioAsync(int? invernaderoId, string tipo, string nivel, string titulo, string mensaje,
        double? valor, CancellationToken ct)
    {
        var abierta = await db.Alertas.AnyAsync(
            a => a.Tipo == tipo && a.InvernaderoId == invernaderoId && a.ResueltaEn == null, ct);
        if (abierta)
            return;

        try
        {
            await GuardarAsync(new Alerta
            {
                InvernaderoId = invernaderoId,
                Tipo = tipo,
                Nivel = nivel,
                Titulo = titulo,
                Mensaje = mensaje,
                Valor = valor,
                FechaHora = Ahora
            }, ct);
        }
        catch (DbUpdateException ex) when (Data.ErroresBd.EsDuplicado(ex))
        {
            // Otra lectura abrió el mismo episodio al mismo tiempo (índice UX_Alertas_Abierta): ya está avisado
            db.ChangeTracker.Clear();
        }
    }

    /// <summary>¿Llegó una lectura de nivel_deposito de ese invernadero en los últimos minutos (antes de esta lectura)?</summary>
    private Task<bool> HaySensorDeNivelAsync(int? invernaderoId, DateTime fechaLectura, CancellationToken ct)
    {
        var fecha = Utc(fechaLectura);
        var desde = fecha - TimeSpan.FromMinutes(opciones.MinutosSensorNivelReciente);
        return db.Lecturas.AnyAsync(l => l.Tipo == "nivel_deposito" && l.InvernaderoId == invernaderoId &&
                                         l.FechaHora >= desde && l.FechaHora <= fecha, ct);
    }

    /// <summary>El valor volvió a la normalidad: el próximo problema será un episodio nuevo (y una alerta nueva).</summary>
    private async Task CerrarEpisodioAsync(int? invernaderoId, string tipo, CancellationToken ct)
    {
        var abiertas = await db.Alertas
            .Where(a => a.Tipo == tipo && a.InvernaderoId == invernaderoId && a.ResueltaEn == null)
            .ToListAsync(ct);
        if (abiertas.Count == 0)
            return;
        foreach (var a in abiertas)
            a.ResueltaEn = Ahora;
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Episodio {Tipo} terminado", tipo);
    }

    private async Task GuardarAsync(Alerta alerta, CancellationToken ct)
    {
        db.Alertas.Add(alerta);
        await db.SaveChangesAsync(ct);
        logger.LogInformation("Alerta {Tipo} ({Nivel}) creada: {Mensaje}", alerta.Tipo, alerta.Nivel, alerta.Mensaje);
        cola.Encolar(alerta.Id);
    }

    private static DateTime Utc(DateTime fecha) =>
        fecha.Kind == DateTimeKind.Unspecified ? DateTime.SpecifyKind(fecha, DateTimeKind.Utc) : fecha.ToUniversalTime();
}
