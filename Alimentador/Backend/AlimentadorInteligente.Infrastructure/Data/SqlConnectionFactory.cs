using AlimentadorInteligente.Application.Exceptions;
using Microsoft.Data.SqlClient;

namespace AlimentadorInteligente.Infrastructure.Data;

// Crea conexiones ADO.NET hacia Azure SQL
public class SqlConnectionFactory(string connectionString)
{
    public async Task<SqlConnection> OpenAsync()
    {
        if (string.IsNullOrWhiteSpace(connectionString)) throw AppException.Unavailable("Falta configurar ConnectionStrings__DefaultConnection para Azure SQL.");
        var connection = new SqlConnection(connectionString);
        await connection.OpenAsync();
        return connection;
    }
}
