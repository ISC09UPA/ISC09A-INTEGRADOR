using InvernaderoInteligente.Application.Exceptions;

namespace InvernaderoInteligente.Infrastructure.Services.Prediccion;

/// <summary>
/// Las variables del modelo, calculadas igual que Invernadero/ML/score.py (_desde_historial) con
/// entrenar.variables_riego y entrenar.variables_crecimiento (pandas). Cualquier cambio allá se replica aquí;
/// PrediccionLocalTests compara contra la respuesta de score.py (ML/modelos/onnx/paridad.json).
/// </summary>
public static class VariablesPrediccion
{
    /// <summary>Última fila completa de cada tabla: variables por nombre y su momento (UTC).</summary>
    public sealed record Fila(DateTime Momento, IReadOnlyDictionary<string, double> Valores)
    {
        public double this[string nombre] => Valores[nombre];
    }

    private static readonly string[] Sensores = ["humedad_suelo", "temperatura", "humedad_aire", "luz", "nivel_deposito"];
    private const int LimiteInterpolacion = 6;

    public static (Fila Riego, Fila Crecimiento) Calcular(
        DatosDemoPrediccion.Historial historial, ModeloMetadatos modelo)
    {
        if (historial.Lecturas.Count == 0)
            throw new DatosInsuficientesException("Se requiere el arreglo 'lecturas'.");
        var horas = TablaHoraria(historial.Lecturas);
        var riegos = historial.Riegos.Select(r => (Utc(r.FechaHoraInicio), r.VolumenMl)).ToList();

        var filaRiego = UltimaCompleta(VariablesRiego(horas, riegos), modelo.Variables["riego_horas"]);

        if (historial.Mediciones.Count == 0)
            throw new DatosInsuficientesException(
                "Se requiere el arreglo 'mediciones' (altura_cm y hojas) para el modelo de crecimiento.");
        var columnas = modelo.Variables["crecimiento_altura"].Append("potencial_logistico").Distinct().ToList();
        var filaCrecimiento = UltimaCompleta(VariablesCrecimiento(horas, riegos, historial.Mediciones, modelo), columnas);
        return (filaRiego, filaCrecimiento);
    }

    // ── Tabla por hora: pivot_table(mean) → resample("1h").mean() → interpolate(limit=6, both) ──

    private sealed record Tabla(DateTime[] Indice, Dictionary<string, double[]> Columnas)
    {
        public double[] Columna(string nombre) =>
            Columnas.TryGetValue(nombre, out var c) ? c : Enumerable.Repeat(double.NaN, Indice.Length).ToArray();
    }

    private static Tabla TablaHoraria(IReadOnlyList<DatosDemoPrediccion.Lectura> lecturas)
    {
        var inicio = Hora(lecturas.Min(l => Utc(l.FechaHora)));
        var fin = Hora(lecturas.Max(l => Utc(l.FechaHora)));
        var n = (int)(fin - inicio).TotalHours + 1;
        var indice = Enumerable.Range(0, n).Select(i => inicio.AddHours(i)).ToArray();

        var columnas = new Dictionary<string, double[]>();
        foreach (var tipo in lecturas.GroupBy(l => l.Tipo))
        {
            var suma = new double[n];
            var cuenta = new int[n];
            foreach (var l in tipo)
            {
                if (double.IsNaN(l.Valor))
                    continue;
                var i = (int)(Hora(Utc(l.FechaHora)) - inicio).TotalHours;
                suma[i] += l.Valor;
                cuenta[i]++;
            }
            var valores = new double[n];
            for (var i = 0; i < n; i++)
                valores[i] = cuenta[i] > 0 ? suma[i] / cuenta[i] : double.NaN;
            columnas[tipo.Key] = Interpolar(valores, LimiteInterpolacion);
        }
        return new Tabla(indice, columnas);
    }

    /// <summary>
    /// pandas interpolate(method="linear", limit, limit_direction="both"): un hueco se llena si está a no más de
    /// <paramref name="limite"/> posiciones de un valor por cualquiera de los dos lados; afuera de los extremos el
    /// valor se repite (np.interp).
    /// </summary>
    public static double[] Interpolar(double[] y, int limite)
    {
        var validos = Enumerable.Range(0, y.Length).Where(i => !double.IsNaN(y[i])).ToArray();
        var r = (double[])y.Clone();
        if (validos.Length == 0)
            return r;
        for (var i = 0; i < y.Length; i++)
        {
            if (!double.IsNaN(y[i]))
                continue;
            var siguiente = Array.BinarySearch(validos, i);
            siguiente = ~siguiente; // índice en validos del primer válido después de i
            int? antes = siguiente > 0 ? validos[siguiente - 1] : null;
            int? despues = siguiente < validos.Length ? validos[siguiente] : null;
            var cerca = (antes is { } a && i - a <= limite) || (despues is { } d && d - i <= limite);
            if (!cerca)
                continue;
            r[i] = (antes, despues) switch
            {
                ({ } a2, { } d2) => y[a2] + (y[d2] - y[a2]) * (i - a2) / (d2 - a2),
                ({ } a2, null) => y[a2],
                (null, { } d2) => y[d2],
                _ => double.NaN
            };
        }
        return r;
    }

    // ── entrenar.variables_riego ──

    private static (DateTime[] Indice, Dictionary<string, double[]> Columnas) VariablesRiego(
        Tabla t, List<(DateTime Fecha, double Ml)> riegos)
    {
        var n = t.Indice.Length;
        var c = new Dictionary<string, double[]>();
        foreach (var s in Sensores)
            c[s] = t.Columna(s);

        c["hora_sin"] = t.Indice.Select(h => Math.Sin(2 * Math.PI * (h.Hour + h.Minute / 60.0) / 24.0)).ToArray();
        c["hora_cos"] = t.Indice.Select(h => Math.Cos(2 * Math.PI * (h.Hour + h.Minute / 60.0) / 24.0)).ToArray();

        var humedad = c["humedad_suelo"];
        foreach (var ventana in new[] { 3, 6 })
        {
            var secado = new double[n];
            for (var i = 0; i < n; i++)
            {
                // (shift(ventana) - actual) / ventana, clip(lower=0) conserva los NaN
                var caida = i < ventana ? double.NaN : (humedad[i - ventana] - humedad[i]) / ventana;
                secado[i] = double.IsNaN(caida) ? double.NaN : Math.Max(caida, 0.0);
            }
            c[$"secado_{ventana}h"] = secado;
        }

        c["temp_media_6h"] = Movil(c["temperatura"], 6, 3, Media);
        c["temp_max_24h"] = Movil(c["temperatura"], 24, 12, Enumerable.Max);
        c["luz_media_6h"] = Movil(c["luz"], 6, 3, Media);
        c["luz_media_24h"] = Movil(c["luz"], 24, 12, Media);

        // resample("1h").sum()/count() de los riegos, reindexado a las horas de la tabla (fuera de rango se ignora)
        var agua = new double[n];
        var conteo = new double[n];
        foreach (var (fecha, ml) in riegos)
        {
            var i = (int)Math.Floor((Hora(fecha) - t.Indice[0]).TotalHours);
            if (i < 0 || i >= n)
                continue;
            if (!double.IsNaN(ml))
            {
                agua[i] += ml;
                conteo[i]++;
            }
        }
        c["agua_24h_ml"] = Movil(agua, 24, 1, Enumerable.Sum);
        c["riegos_24h"] = Movil(conteo, 24, 1, Enumerable.Sum);
        return (t.Indice, c);
    }

    // ── entrenar.variables_crecimiento ──

    private static (DateTime[] Indice, Dictionary<string, double[]> Columnas) VariablesCrecimiento(
        Tabla t, List<(DateTime Fecha, double Ml)> riegos, IReadOnlyList<DatosDemoPrediccion.MedicionDemo> mediciones,
        ModeloMetadatos modelo)
    {
        foreach (var requerida in new[] { "temperatura", "luz", "humedad_suelo" })
            if (!t.Columnas.ContainsKey(requerida))
                throw new DatosInsuficientesException($"KeyError: '{requerida}'");

        var primerDia = t.Indice[0].Date;
        var dias = (int)(t.Indice[^1].Date - primerDia).TotalDays + 1;
        int Dia(DateTime h) => (int)(h.Date - primerDia).TotalDays;

        double[] PorDia(string columna, Func<IEnumerable<double>, double> f)
        {
            var valores = t.Columna(columna);
            var r = new double[dias];
            for (var d = 0; d < dias; d++)
            {
                var delDia = Enumerable.Range(0, t.Indice.Length)
                    .Where(i => Dia(t.Indice[i]) == d && !double.IsNaN(valores[i])).Select(i => valores[i]).ToList();
                r[d] = delDia.Count == 0 ? double.NaN : f(delDia);
            }
            return r;
        }

        var tempMedia = PorDia("temperatura", Media);
        var tempMax = PorDia("temperatura", Enumerable.Max);
        var luzMedia = PorDia("luz", Media);
        var humedadMedia = PorDia("humedad_suelo", Media);
        var humedad = t.Columna("humedad_suelo");
        var horasEstres = new double[dias];
        for (var i = 0; i < t.Indice.Length; i++)
            if (humedad[i] < modelo.HumedadMinima)
                horasEstres[Dia(t.Indice[i])]++;
        var aguaDia = new double[dias];
        foreach (var (fecha, ml) in riegos)
        {
            var d = Dia(fecha);
            if (d >= 0 && d < dias && !double.IsNaN(ml))
                aguaDia[d] += ml;
        }

        var c = new Dictionary<string, double[]>
        {
            ["dias_desde_inicio"] = Enumerable.Range(0, dias).Select(d => (double)d).ToArray(),
            ["temp_media_7d"] = Movil(tempMedia, 7, 3, Media),
            ["temp_max_7d"] = Movil(tempMax, 7, 3, Enumerable.Max),
            ["luz_media_7d"] = Movil(luzMedia, 7, 3, Media),
            ["humedad_suelo_media_7d"] = Movil(humedadMedia, 7, 3, Media),
            ["horas_estres_7d"] = Movil(horasEstres, 7, 3, Enumerable.Sum),
            ["agua_7d_ml"] = Movil(aguaDia, 7, 3, Enumerable.Sum),
        };
        var acumulada = 0.0;
        c["agua_acum_ml"] = aguaDia.Select(a => acumulada += a).ToArray();

        // join(mediciones, how="inner"): una fila por medición que cae en un día con lecturas
        var filas = mediciones
            .Select(m => (Dia: Dia(Utc(m.Fecha)), m.AlturaCm, Hojas: (double)m.Hojas))
            .Where(m => m.Dia >= 0 && m.Dia < dias)
            .OrderBy(m => m.Dia)
            .ToList();
        var resultado = new Dictionary<string, double[]>();
        foreach (var (nombre, columna) in c)
            resultado[nombre] = filas.Select(f => columna[f.Dia]).ToArray();
        resultado["altura_cm"] = filas.Select(f => f.AlturaCm).ToArray();
        resultado["hojas"] = filas.Select(f => f.Hojas).ToArray();
        resultado["potencial_logistico"] = filas.Select(f => f.AlturaCm * (1.0 - f.AlturaCm / modelo.AlturaMaximaCm)).ToArray();
        return (filas.Select(f => primerDia.AddDays(f.Dia)).ToArray(), resultado);
    }

    // ── utilidades ──

    /// <summary>rolling(ventana, min_periods).f(): sobre los valores no NaN de las últimas <paramref name="ventana"/> filas.</summary>
    private static double[] Movil(double[] y, int ventana, int minimo, Func<IEnumerable<double>, double> f)
    {
        var r = new double[y.Length];
        for (var i = 0; i < y.Length; i++)
        {
            var valores = y.Skip(Math.Max(0, i - ventana + 1)).Take(Math.Min(ventana, i + 1)).Where(v => !double.IsNaN(v)).ToList();
            r[i] = valores.Count >= minimo ? f(valores) : double.NaN;
        }
        return r;
    }

    private static double Media(IEnumerable<double> v) => v.Average();

    private static Fila UltimaCompleta((DateTime[] Indice, Dictionary<string, double[]> Columnas) tabla, IReadOnlyList<string> columnas)
    {
        for (var i = tabla.Indice.Length - 1; i >= 0; i--)
        {
            if (columnas.All(c => tabla.Columnas.TryGetValue(c, out var v) && !double.IsNaN(v[i])))
                return new Fila(tabla.Indice[i], columnas.ToDictionary(c => c, c => tabla.Columnas[c][i]));
        }
        throw new DatosInsuficientesException("No hay ninguna fila con todas las variables; faltan datos de sensores.");
    }

    private static DateTime Hora(DateTime f) => new(f.Year, f.Month, f.Day, f.Hour, 0, 0, DateTimeKind.Utc);

    private static DateTime Utc(DateTime f) => f.Kind switch
    {
        DateTimeKind.Utc => f,
        DateTimeKind.Local => f.ToUniversalTime(),
        _ => DateTime.SpecifyKind(f, DateTimeKind.Utc)
    };
}
