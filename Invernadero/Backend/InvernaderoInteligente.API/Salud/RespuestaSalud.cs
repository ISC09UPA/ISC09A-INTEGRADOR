using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Unicode;
using InvernaderoInteligente.Infrastructure.Configuracion;
using Microsoft.Extensions.Diagnostics.HealthChecks;

namespace InvernaderoInteligente.API.Salud;

/// <summary>
/// JSON de GET /api/Salud (solo admin): estado de cada chequeo y de cada servicio configurable.
/// Lista los nombres de las variables que faltan, nunca sus valores.
/// </summary>
public static class RespuestaSalud
{
    // Acentos legibles; los caracteres especiales de HTML se siguen escapando
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        Encoder = JavaScriptEncoder.Create(UnicodeRanges.All)
    };

    public static Task EscribirAsync(HttpContext http, HealthReport reporte)
    {
        var resumen = http.RequestServices.GetRequiredService<ResumenConfiguracion>();

        var cuerpo = new
        {
            estado = Texto(reporte.Status),
            revisadoEn = DateTime.UtcNow,
            duracionMs = Math.Round(reporte.TotalDuration.TotalMilliseconds),
            chequeos = reporte.Entries.Select(e => new
            {
                nombre = e.Key,
                estado = Texto(e.Value.Status),
                descripcion = e.Value.Description,
                datos = e.Value.Data.Count == 0 ? null : e.Value.Data
            }),
            servicios = resumen.Servicios.Select(s => new
            {
                servicio = s.Servicio,
                para = s.Para,
                obligatorio = s.Importancia == Importancia.Obligatoria,
                configurado = s.Configurado,
                faltan = s.Faltantes
            })
        };

        http.Response.ContentType = "application/json; charset=utf-8";
        return http.Response.WriteAsync(JsonSerializer.Serialize(cuerpo, Json));
    }

    private static string Texto(HealthStatus estado) => estado switch
    {
        HealthStatus.Healthy => "ok",
        HealthStatus.Degraded => "degradado",
        _ => "error"
    };
}
