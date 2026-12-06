using System.Data;
using Microsoft.Data.SqlClient;

namespace AlimentadorInteligente.Infrastructure.Data;

internal static class SqlExtensions
{
    // Agrega un parámetro; null => DBNull, DateOnly => DateTime
    public static void AddParam(this SqlCommand cmd, string name, object? value)
    {
        object v = value switch
        {
            null => DBNull.Value,
            DateOnly d => d.ToDateTime(TimeOnly.MinValue),
            _ => value,
        };
        cmd.Parameters.AddWithValue(name, v);
    }

    // DATETIME2 explícito (AddWithValue usaría DATETIME, que redondea los milisegundos)
    public static void AddDateTime2(this SqlCommand cmd, string name, DateTime value)
        => cmd.Parameters.Add(name, SqlDbType.DateTime2).Value = value;

    public static string? GetNullableString(this SqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);

    public static int? GetNullableInt(this SqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetInt32(i);

    public static decimal? GetNullableDecimal(this SqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetDecimal(i);

    // Las fechas se guardan en UTC; se marcan como tal para que el JSON lleve la "Z"
    public static DateTime GetUtc(this SqlDataReader r, int i) => DateTime.SpecifyKind(r.GetDateTime(i), DateTimeKind.Utc);
}
