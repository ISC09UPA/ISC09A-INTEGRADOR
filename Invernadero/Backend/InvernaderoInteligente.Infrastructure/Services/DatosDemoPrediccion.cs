using System.Globalization;

namespace InvernaderoInteligente.Infrastructure.Services;

/// <summary>
/// Historial de demostración (Invernadero/ML/datos/*.csv, 60 días simulados) para que la
/// predicción funcione en la demo mientras no haya ~8 días de lecturas reales.
/// Las fechas se recorren para que el último dato quede en la hora actual.
/// </summary>
public static class DatosDemoPrediccion
{
    public sealed record Lectura(string Tipo, double Valor, DateTime FechaHora);
    public sealed record RiegoDemo(DateTime FechaHoraInicio, double VolumenMl);
    public sealed record MedicionDemo(DateTime Fecha, double AlturaCm, int Hojas);
    public sealed record Historial(List<Lectura> Lecturas, List<RiegoDemo> Riegos, List<MedicionDemo> Mediciones);

    private static readonly Lazy<Historial?> Original = new(Cargar);

    /// <summary>Carpeta donde el .csproj copia los CSV (DatosDemo junto a la API).</summary>
    public static string Carpeta => Path.Combine(AppContext.BaseDirectory, "DatosDemo");

    public static bool Disponible => Original.Value is not null;

    /// <summary>Últimos `dias` días del historial demo, recorridos para terminar en `ahora`.</summary>
    public static Historial? Obtener(int dias, DateTime ahora)
    {
        var datos = Original.Value;
        if (datos is null || datos.Lecturas.Count == 0)
            return null;

        var ultima = datos.Lecturas.Max(l => l.FechaHora);
        var finHora = new DateTime(ahora.Year, ahora.Month, ahora.Day, ahora.Hour, 0, 0, DateTimeKind.Utc);
        var corrimiento = finHora - ultima;
        // Las mediciones son por día: se recorren días completos
        var corrimientoDias = TimeSpan.FromDays(Math.Round(corrimiento.TotalDays));
        var desde = finHora.AddDays(-dias);

        return new Historial(
            datos.Lecturas
                .Select(l => l with { FechaHora = l.FechaHora + corrimiento })
                .Where(l => l.FechaHora >= desde)
                .ToList(),
            datos.Riegos
                .Select(r => r with { FechaHoraInicio = r.FechaHoraInicio + corrimiento })
                .Where(r => r.FechaHoraInicio >= desde)
                .ToList(),
            datos.Mediciones
                .Select(m => m with { Fecha = m.Fecha + corrimientoDias })
                .Where(m => m.Fecha <= finHora)
                .ToList());
    }

    private static Historial? Cargar()
    {
        try
        {
            var lecturas = LeerCsv("lecturas.csv")
                .Select(f => new Lectura(f["tipo"], Numero(f["valor"]), Fecha(f["fechaHora"])))
                .ToList();
            var riegos = LeerCsv("riegos.csv")
                .Select(f => new RiegoDemo(Fecha(f["fechaHoraInicio"]),
                    string.IsNullOrEmpty(f["volumenMl"]) ? 0 : Numero(f["volumenMl"])))
                .ToList();
            var mediciones = LeerCsv("mediciones.csv")
                .Select(f => new MedicionDemo(Fecha(f["fecha"]), Numero(f["altura_cm"]), (int)Numero(f["hojas"])))
                .ToList();
            return new Historial(lecturas, riegos, mediciones);
        }
        catch (Exception)
        {
            return null; // sin CSV no hay modo demostración; la API responde 422 como antes
        }
    }

    // Los CSV del generador no tienen comas dentro de los campos
    private static IEnumerable<Dictionary<string, string>> LeerCsv(string nombre)
    {
        using var lector = new StreamReader(Path.Combine(Carpeta, nombre));
        var encabezados = lector.ReadLine()!.TrimStart('﻿').Split(',');
        string? linea;
        var filas = new List<Dictionary<string, string>>();
        while ((linea = lector.ReadLine()) is not null)
        {
            if (string.IsNullOrWhiteSpace(linea))
                continue;
            var valores = linea.Split(',');
            var fila = new Dictionary<string, string>();
            for (var i = 0; i < encabezados.Length; i++)
                fila[encabezados[i]] = i < valores.Length ? valores[i] : string.Empty;
            filas.Add(fila);
        }
        return filas;
    }

    private static double Numero(string texto) => double.Parse(texto, CultureInfo.InvariantCulture);

    private static DateTime Fecha(string texto) =>
        DateTime.Parse(texto, CultureInfo.InvariantCulture,
            DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal);
}
