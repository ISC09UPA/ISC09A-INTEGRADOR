using Microsoft.Data.SqlClient;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.Models;
using AlimentadorInteligente.Infrastructure.Data;

namespace AlimentadorInteligente.Infrastructure.Daos;

public class UserDao(SqlConnectionFactory factory) : IUserDao
{
    private const string Columns = "id, name, email, password_hash, created_at";

    public Task<User?> GetByIdAsync(int id) => QuerySingleAsync("id = @v", id);

    public Task<User?> GetByEmailAsync(string email) => QuerySingleAsync("email = @v", email);

    public async Task<int> CreateAsync(User user)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            "INSERT INTO users (name, email, password_hash) OUTPUT INSERTED.id VALUES (@name, @email, @hash)", cn);
        cmd.AddParam("@name", user.Name);
        cmd.AddParam("@email", user.Email);
        cmd.AddParam("@hash", user.PasswordHash);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync());
    }

    private async Task<User?> QuerySingleAsync(string where, object value)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand($"SELECT {Columns} FROM users WHERE {where}", cn);
        cmd.AddParam("@v", value);
        await using var r = await cmd.ExecuteReaderAsync();
        if (!await r.ReadAsync()) return null;
        return new User
        {
            Id = r.GetInt32(0),
            Name = r.GetString(1),
            Email = r.GetString(2),
            PasswordHash = r.GetString(3),
            CreatedAt = r.GetUtc(4),
        };
    }
}
