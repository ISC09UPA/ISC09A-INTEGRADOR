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

    public static string? GetNullableString(this SqlDataReader r, int i) => r.IsDBNull(i) ? null : r.GetString(i);

    // Las fechas se guardan en UTC; se marcan como tal para que el JSON lleve la "Z"
    public static DateTime GetUtc(this SqlDataReader r, int i) => DateTime.SpecifyKind(r.GetDateTime(i), DateTimeKind.Utc);
}
