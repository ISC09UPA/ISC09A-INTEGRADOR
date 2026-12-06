using Microsoft.Data.SqlClient;

namespace AlimentadorInteligente.Infrastructure.Data;

// Crea conexiones ADO.NET hacia Azure SQL
public class SqlConnectionFactory(string connectionString)
{
    public async Task<SqlConnection> OpenAsync()
    {
        var connection = new SqlConnection(connectionString);
        await connection.OpenAsync();
        return connection;
    }
}
