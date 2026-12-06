using Microsoft.Data.SqlClient;
using System.Text.RegularExpressions;

// Herramienta de preparación: recibe la conexión en el entorno, nunca en argumentos ni logs.
var connection = Environment.GetEnvironmentVariable("ALIMENTADOR_SQL_CONNECTION");
if (string.IsNullOrWhiteSpace(connection) || args.Length != 1)
{
    Console.Error.WriteLine("Configura ALIMENTADOR_SQL_CONNECTION y pasa la ruta del esquema SQL.");
    return 1;
}
try
{
    await using var cn = new SqlConnection(connection);
    await cn.OpenAsync();
    var text = await File.ReadAllTextAsync(args[0]);
    foreach (var batch in Regex.Split(text, @"^\s*GO\s*(?:--[^\r\n]*)?$", RegexOptions.Multiline | RegexOptions.IgnoreCase))
    {
        if (string.IsNullOrWhiteSpace(batch)) continue;
        await using var cmd = new SqlCommand(batch, cn) { CommandTimeout = 120 };
        await cmd.ExecuteNonQueryAsync();
    }
    Console.WriteLine("Esquema SQL aplicado correctamente.");
    return 0;
}
catch (SqlException e) when (e.Number == 40615)
{
    var ip = Regex.Match(e.Message, @"(?:\d{1,3}\.){3}\d{1,3}").Value;
    Console.Error.WriteLine("FIREWALL_IP " + ip);
    return 2;
}
catch (SqlException e)
{
    Console.Error.WriteLine("SQL_ERROR " + e.Number + ": revisar conexión, permisos o esquema; no se muestran credenciales.");
    return 1;
}
