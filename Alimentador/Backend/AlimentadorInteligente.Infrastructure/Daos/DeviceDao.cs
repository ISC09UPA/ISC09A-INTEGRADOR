using Microsoft.Data.SqlClient;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.Models;
using AlimentadorInteligente.Infrastructure.Data;

namespace AlimentadorInteligente.Infrastructure.Daos;

public class DeviceDao(SqlConnectionFactory factory) : IDeviceDao
{
    private const string Columns = "id, user_id, deposito_pct, nivel_deposito, peso_plato_g, last_seen_at, created_at";

    public Task<Device?> GetByIdAsync(string id) => QuerySingleAsync("id = @v", id);

    public Task<Device?> GetByUserAsync(int userId) => QuerySingleAsync("user_id = @v", userId);

    public async Task EnsureExistsAsync(string id)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"INSERT INTO devices (id)
              SELECT @id WHERE NOT EXISTS (SELECT 1 FROM devices WITH (UPDLOCK, HOLDLOCK) WHERE id = @id)", cn);
        cmd.AddParam("@id", id);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task SetOwnerAsync(string id, int? userId)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand("UPDATE devices SET user_id = @userId WHERE id = @id", cn);
        cmd.AddParam("@id", id);
        cmd.AddParam("@userId", userId);
        await cmd.ExecuteNonQueryAsync();
    }

    public async Task UpdateStatusAsync(string id, decimal? depositoPct, string? nivelDeposito, decimal? pesoPlatoG, DateTime seenAt)
    {
        await using var cn = await factory.OpenAsync();
        // Un evento atrasado (reenviado después) no pisa un estado más nuevo
        await using var cmd = new SqlCommand(
            @"UPDATE devices SET
                  deposito_pct   = COALESCE(@pct, deposito_pct),
                  nivel_deposito = COALESCE(@nivel, nivel_deposito),
                  peso_plato_g   = COALESCE(@peso, peso_plato_g),
                  last_seen_at   = @seen
              WHERE id = @id AND (last_seen_at IS NULL OR last_seen_at <= @seen)", cn);
        cmd.AddParam("@id", id);
        cmd.AddParam("@pct", depositoPct);
        cmd.AddParam("@nivel", nivelDeposito);
        cmd.AddParam("@peso", pesoPlatoG);
        cmd.AddDateTime2("@seen", seenAt);
        await cmd.ExecuteNonQueryAsync();
    }

    private async Task<Device?> QuerySingleAsync(string where, object value)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand($"SELECT {Columns} FROM devices WHERE {where}", cn);
        cmd.AddParam("@v", value);
        await using var r = await cmd.ExecuteReaderAsync();
        if (!await r.ReadAsync()) return null;
        return new Device
        {
            Id = r.GetString(0),
            UserId = r.GetNullableInt(1),
            DepositoPct = r.GetNullableDecimal(2),
            NivelDeposito = r.GetNullableString(3),
            PesoPlatoG = r.GetNullableDecimal(4),
            LastSeenAt = r.IsDBNull(5) ? null : r.GetUtc(5),
            CreatedAt = r.GetUtc(6),
        };
    }
}
