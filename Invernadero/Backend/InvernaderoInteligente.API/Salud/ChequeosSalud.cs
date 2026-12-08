using InvernaderoInteligente.Infrastructure.Configuracion;
using InvernaderoInteligente.Infrastructure.Data;
using InvernaderoInteligente.Infrastructure.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace InvernaderoInteligente.API.Salud;

/// <summary>Resultado de <see cref="RevisionConfiguracion"/> calculado una vez al arrancar.</summary>
public sealed record ResumenConfiguracion(IReadOnlyList<EstadoServicio> Servicios);

/// <summary>Unhealthy si falta algo obligatorio; Degraded si falta algún servicio opcional.</summary>
public sealed class ConfiguracionHealthCheck(ResumenConfiguracion resumen) : IHealthCheck
{
    public Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        var obligatorios = Nombres(Importancia.Obligatoria);
        var opcionales = Nombres(Importancia.Opcional);

        if (obligatorios.Length > 0)
            return Task.FromResult(HealthCheckResult.Unhealthy(
                $"Falta configuración obligatoria: {obligatorios}." +
                (opcionales.Length > 0 ? $" Opcionales sin configurar: {opcionales}." : "")));

        return Task.FromResult(opcionales.Length > 0
            ? HealthCheckResult.Degraded($"Opcionales sin configurar: {opcionales}.")
            : HealthCheckResult.Healthy("Toda la configuración está completa."));

        string Nombres(Importancia importancia) => string.Join(", ", resumen.Servicios
            .Where(s => s.Importancia == importancia && !s.Configurado)
            .Select(s => s.Servicio));
    }
}

/// <summary>La API puede abrir conexión con la base de datos.</summary>
public sealed class BaseDatosHealthCheck(InvernaderoDbContext db) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        try
        {
            return await db.Database.CanConnectAsync(ct)
                ? HealthCheckResult.Healthy("Conexión correcta.")
                : HealthCheckResult.Unhealthy("No se pudo conectar con la base de datos.");
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            // El detalle va al log del health check; la respuesta no expone la excepción
            return HealthCheckResult.Unhealthy("No se pudo conectar con la base de datos.", ex);
        }
    }
}

/// <summary>
/// La Raspberry está mandando datos: Degraded si la última lectura es más vieja que
/// Alertas__MinutosSinDatos (el mismo límite de la alerta "Raspberry sin datos").
/// </summary>
public sealed class TelemetriaHealthCheck(InvernaderoDbContext db, AlertaOpciones opciones) : IHealthCheck
{
    public async Task<HealthCheckResult> CheckHealthAsync(HealthCheckContext context, CancellationToken ct = default)
    {
        var ultima = await db.Lecturas.AsNoTracking()
            .OrderByDescending(l => l.FechaHora)
            .Select(l => (DateTime?)l.FechaHora)
            .FirstOrDefaultAsync(ct);

        if (ultima is null)
            return HealthCheckResult.Degraded("Todavía no llega ninguna lectura.");

        var minutos = (DateTime.UtcNow - DateTime.SpecifyKind(ultima.Value, DateTimeKind.Utc)).TotalMinutes;
        var datos = new Dictionary<string, object> { ["minutosDesdeUltimaLectura"] = Math.Round(minutos, 1) };

        return minutos <= opciones.MinutosSinDatos
            ? HealthCheckResult.Healthy($"Última lectura hace {Math.Floor(minutos)} min.", datos)
            : HealthCheckResult.Degraded($"La Raspberry no manda lecturas desde hace {Math.Floor(minutos)} min.", data: datos);
    }
}
