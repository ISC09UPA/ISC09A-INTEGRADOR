using Microsoft.Data.SqlClient;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.Models;
using AlimentadorInteligente.Infrastructure.Data;

namespace AlimentadorInteligente.Infrastructure.Daos;

public class LevelChangeDao(SqlConnectionFactory factory) : ILevelChangeDao
{
    public async Task<bool> AddAsync(LevelChange l)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"INSERT INTO level_changes (device_id, nivel, nivel_anterior, alerta, deposito_pct, created_at)
              SELECT @deviceId, @nivel, @anterior, @alerta, @pct, @createdAt
              WHERE NOT EXISTS (
                  SELECT 1 FROM level_changes WITH (UPDLOCK, HOLDLOCK)
                  WHERE device_id = @deviceId AND created_at = @createdAt AND nivel = @nivel)", cn);
        cmd.AddParam("@deviceId", l.DeviceId);
        cmd.AddParam("@nivel", l.Nivel);
        cmd.AddParam("@anterior", l.NivelAnterior);
        cmd.AddParam("@alerta", l.Alerta);
        cmd.AddParam("@pct", l.DepositoPct);
        cmd.AddDateTime2("@createdAt", l.CreatedAt);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    public async Task<IReadOnlyList<LevelChange>> GetByDeviceAsync(string deviceId, int limit)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"SELECT TOP (@limit) id, device_id, nivel, nivel_anterior, alerta, deposito_pct, created_at
              FROM level_changes
              WHERE device_id = @deviceId
              ORDER BY created_at DESC, id DESC", cn);
        cmd.AddParam("@deviceId", deviceId);
        cmd.AddParam("@limit", limit);
        await using var r = await cmd.ExecuteReaderAsync();
        var list = new List<LevelChange>();
        while (await r.ReadAsync())
        {
            list.Add(new LevelChange
            {
                Id = r.GetInt32(0),
                DeviceId = r.GetString(1),
                Nivel = r.GetString(2),
                NivelAnterior = r.GetNullableString(3),
                Alerta = r.GetBoolean(4),
                DepositoPct = r.GetNullableDecimal(5),
                CreatedAt = r.GetUtc(6),
            });
        }
        return list;
    }
}
