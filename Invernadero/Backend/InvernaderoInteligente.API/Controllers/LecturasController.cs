using Microsoft.AspNetCore.Authorization;
using System.Globalization;
using System.Text;
using Microsoft.AspNetCore.Mvc;
using InvernaderoInteligente.Application.DTOs;
using InvernaderoInteligente.Application.Interfaces;

namespace InvernaderoInteligente.API.Controllers;

[ApiController]
[Authorize]
[Route("api/[controller]")]
public class LecturasController : ControllerBase
{
    private readonly ILecturaService _service;

    public LecturasController(ILecturaService service) => _service = service;

    /// <summary>Registra una nueva lectura de sensor.</summary>
    [HttpPost]
    [AllowAnonymous] // protegido por la API key (X-Api-Key) de la Function, ver ApiKeyMiddleware
    [ProducesResponseType(typeof(LecturaDto), StatusCodes.Status201Created)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    [ProducesResponseType(StatusCodes.Status409Conflict)]
    public async Task<ActionResult<LecturaDto>> Post([FromBody] CrearLecturaDto dto, CancellationToken ct)
    {
        var creada = await _service.CrearAsync(dto, ct);
        return CreatedAtAction(nameof(GetPorId), new { id = creada.Id }, creada);
    }

    /// <summary>Consulta lecturas (más recientes primero) con filtros opcionales.</summary>
    [HttpGet]
    [ProducesResponseType(typeof(IEnumerable<LecturaDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IEnumerable<LecturaDto>>> Get([FromQuery] FiltroLecturasDto filtro, CancellationToken ct)
    {
        var lecturas = await _service.ObtenerAsync(filtro, ct);
        return Ok(lecturas);
    }

    /// <summary>
    /// La lectura más reciente de cada tipo (humedad_suelo, temperatura, luz…), una fila por tipo.
    /// La usa la pantalla de inicio de la app en lugar de descargar cientos de lecturas.
    /// </summary>
    [HttpGet("actuales")]
    [ProducesResponseType(typeof(IEnumerable<LecturaDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IEnumerable<LecturaDto>>> GetActuales(
        [FromQuery] FiltroLecturasActualesDto filtro,
        CancellationToken ct)
    {
        return Ok(await _service.ObtenerActualesAsync(filtro, ct));
    }

    /// <summary>Exporta el historial filtrado de lecturas como CSV en orden cronológico.</summary>
    [HttpGet("exportar.csv")]
    [Produces("text/csv")]
    [ProducesResponseType(typeof(FileContentResult), StatusCodes.Status200OK)]
    public async Task<IActionResult> ExportarCsv([FromQuery] FiltroExportacionLecturasDto filtro, CancellationToken ct)
    {
        var lecturas = await _service.ObtenerParaExportacionAsync(filtro, ct);
        var csv = new StringBuilder();

        AgregarFilaCsv(csv, "id", "sensorId", "tipo", "valor", "unidad", "invernaderoId", "fechaHora");
        foreach (var lectura in lecturas)
        {
            AgregarFilaCsv(
                csv,
                lectura.Id.ToString(CultureInfo.InvariantCulture),
                EscaparTexto(lectura.SensorId),
                EscaparTexto(lectura.Tipo),
                lectura.Valor.ToString("R", CultureInfo.InvariantCulture),
                EscaparTexto(lectura.Unidad),
                lectura.InvernaderoId?.ToString(CultureInfo.InvariantCulture),
                lectura.FechaHora.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture));
        }

        var contenido = Encoding.UTF8.GetPreamble()
            .Concat(Encoding.UTF8.GetBytes(csv.ToString()))
            .ToArray();
        var nombre = $"lecturas-{DateTime.UtcNow:yyyyMMdd'T'HHmmss'Z'}.csv";

        return File(contenido, "text/csv; charset=utf-8", nombre);
    }

    /// <summary>
    /// Resumen por día (hora local) y tipo: promedio, mínimo y máximo. Lo usan las gráficas
    /// de historial de la app (GET /api/Lecturas/diario?dias=14).
    /// </summary>
    [HttpGet("diario")]
    [ProducesResponseType(typeof(IEnumerable<ResumenDiarioDto>), StatusCodes.Status200OK)]
    public async Task<ActionResult<IEnumerable<ResumenDiarioDto>>> GetDiario(
        [FromQuery] FiltroResumenDiarioDto filtro,
        CancellationToken ct)
    {
        return Ok(await _service.ObtenerResumenDiarioAsync(filtro, ct));
    }

    /// <summary>Consulta una lectura por su Id.</summary>
    [HttpGet("{id:int}")]
    [ProducesResponseType(typeof(LecturaDto), StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public async Task<ActionResult<LecturaDto>> GetPorId(int id, CancellationToken ct)
    {
        var lectura = await _service.ObtenerPorIdAsync(id, ct);
        return lectura is null ? NotFound() : Ok(lectura);
    }

    private static void AgregarFilaCsv(StringBuilder csv, params string?[] valores)
    {
        csv.AppendJoin(',', valores.Select(EscaparCsv)).Append("\r\n");
    }

    /// <summary>
    /// Texto que viene del dispositivo: si empieza con = + - @ (o tab/retorno), Excel y Sheets lo
    /// ejecutan como fórmula al abrir el CSV. Se le antepone ' para que se vea como texto.
    /// No se usa en columnas numéricas (un -5.2 debe quedar igual).
    /// </summary>
    public static string? EscaparTexto(string? valor) =>
        valor is { Length: > 0 } && "=+-@\t\r".Contains(valor[0]) ? "'" + valor : valor;

    private static string EscaparCsv(string? valor)
    {
        valor ??= string.Empty;
        if (valor.IndexOfAny([',', '"', '\r', '\n']) < 0)
            return valor;

        return $"\"{valor.Replace("\"", "\"\"")}\"";
    }
}
