using System.Data;
using Microsoft.Data.SqlClient;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.Models;
using AlimentadorInteligente.Infrastructure.Data;

namespace AlimentadorInteligente.Infrastructure.Daos;

public class FeedingDao(SqlConnectionFactory factory) : IFeedingDao
{
    private const string Columns =
        @"id, pet_id, device_id, evento, amount_g, source, especie, confianza, deposito_pct, nivel_deposito,
          peso_plato_antes_g, peso_plato_despues_g, distancia_presencia_mm, imagen_url, created_at";

    // Para las estadísticas solo cuentan los ciclos en que sí se sirvió comida
    private const string Served = "evento = 'DISPENSADO'";

    public async Task<bool> AddAsync(Feeding f)
    {
        await using var cn = await factory.OpenAsync();
        // Si la Raspberry reenvía un evento pendiente que ya llegó, no se duplica
        await using var cmd = new SqlCommand(
            @"INSERT INTO feedings (pet_id, device_id, evento, amount_g, source, especie, confianza, deposito_pct, nivel_deposito,
                                   peso_plato_antes_g, peso_plato_despues_g, distancia_presencia_mm, imagen_url, created_at)
              SELECT @petId, @deviceId, @evento, @amount, @source, @especie, @confianza, @depositoPct, @nivelDeposito,
                     @pesoAntes, @pesoDespues, @distancia, @imagenUrl, @createdAt
              WHERE @deviceId IS NULL OR NOT EXISTS (
                  SELECT 1 FROM feedings WITH (UPDLOCK, HOLDLOCK)
                  WHERE device_id = @deviceId AND created_at = @createdAt AND evento = @evento AND source = @source)", cn);
        cmd.AddParam("@petId", f.PetId);
        cmd.AddParam("@deviceId", f.DeviceId);
        cmd.AddParam("@evento", f.Evento);
        cmd.AddParam("@amount", f.AmountG);
        cmd.AddParam("@source", f.Source);
        cmd.AddParam("@especie", f.Especie);
        cmd.AddParam("@confianza", f.Confianza);
        cmd.AddParam("@depositoPct", f.DepositoPct);
        cmd.AddParam("@nivelDeposito", f.NivelDeposito);
        cmd.AddParam("@pesoAntes", f.PesoPlatoAntesG);
        cmd.AddParam("@pesoDespues", f.PesoPlatoDespuesG);
        cmd.AddParam("@distancia", f.DistanciaPresenciaMm);
        cmd.AddParam("@imagenUrl", f.ImagenUrl);
        cmd.AddDateTime2("@createdAt", f.CreatedAt);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    public async Task<IReadOnlyList<Feeding>> GetByPetAsync(int petId, string? source, int limit, int offset)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            $@"SELECT {Columns}
               FROM feedings
               WHERE pet_id = @petId AND (@source IS NULL OR source = @source)
               ORDER BY created_at DESC, id DESC
               OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY", cn);
        cmd.AddParam("@petId", petId);
        cmd.Parameters.Add("@source", SqlDbType.VarChar, 10).Value = (object?)source ?? DBNull.Value;
        cmd.AddParam("@offset", offset);
        cmd.AddParam("@limit", limit);
        return await ReadAllAsync(cmd);
    }

    public async Task<IReadOnlyList<Feeding>> GetByDeviceAsync(string deviceId, int limit, int offset)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            $@"SELECT {Columns}
               FROM feedings
               WHERE device_id = @deviceId
               ORDER BY created_at DESC, id DESC
               OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY", cn);
        cmd.AddParam("@deviceId", deviceId);
        cmd.AddParam("@offset", offset);
        cmd.AddParam("@limit", limit);
        return await ReadAllAsync(cmd);
    }

    public async Task<TodayTotals> GetTodayAsync(int petId)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            $@"SELECT COALESCE(SUM(amount_g), 0), COUNT(*)
               FROM feedings
               WHERE pet_id = @petId AND {Served} AND CAST(created_at AS DATE) = CAST(SYSUTCDATETIME() AS DATE)", cn);
        cmd.AddParam("@petId", petId);
        await using var r = await cmd.ExecuteReaderAsync();
        await r.ReadAsync();
        return new TodayTotals(r.GetInt32(0), r.GetInt32(1));
    }

    public async Task<IReadOnlyList<DailyTotal>> GetDailyTotalsAsync(int petId, int days)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            $@"SELECT CAST(created_at AS DATE) AS day, COALESCE(SUM(amount_g), 0) AS total
               FROM feedings
               WHERE pet_id = @petId AND {Served}
                 AND CAST(created_at AS DATE) >= DATEADD(DAY, -(@days - 1), CAST(SYSUTCDATETIME() AS DATE))
               GROUP BY CAST(created_at AS DATE)", cn);
        cmd.AddParam("@petId", petId);
        cmd.AddParam("@days", days);
        await using var r = await cmd.ExecuteReaderAsync();
        var list = new List<DailyTotal>();
        while (await r.ReadAsync())
            list.Add(new DailyTotal(DateOnly.FromDateTime(r.GetDateTime(0)), r.GetInt32(1)));
        return list;
    }

    public async Task<FeedingSummary> GetSummaryAsync(int petId)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            $@"SELECT CAST(COALESCE(SUM(amount_g), 0) AS BIGINT),
                      COUNT(*),
                      COALESCE(SUM(CASE WHEN source = 'auto' THEN 1 ELSE 0 END), 0),
                      COALESCE(SUM(CASE WHEN source = 'manual' THEN 1 ELSE 0 END), 0),
                      COUNT(DISTINCT CAST(created_at AS DATE)),
                      MAX(created_at)
               FROM feedings
               WHERE pet_id = @petId AND {Served}", cn);
        cmd.AddParam("@petId", petId);
        await using var r = await cmd.ExecuteReaderAsync();
        await r.ReadAsync();
        return new FeedingSummary(
            r.GetInt64(0), r.GetInt32(1), r.GetInt32(2), r.GetInt32(3), r.GetInt32(4),
            r.IsDBNull(5) ? null : r.GetUtc(5));
    }

    private static async Task<IReadOnlyList<Feeding>> ReadAllAsync(SqlCommand cmd)
    {
        await using var r = await cmd.ExecuteReaderAsync();
        var list = new List<Feeding>();
        while (await r.ReadAsync())
        {
            list.Add(new Feeding
            {
                Id = r.GetInt32(0),
                PetId = r.GetNullableInt(1),
                DeviceId = r.GetNullableString(2),
                Evento = r.GetString(3),
                AmountG = r.GetNullableInt(4),
                Source = r.GetString(5),
                Especie = r.GetNullableString(6),
                Confianza = r.GetNullableDecimal(7),
                DepositoPct = r.GetNullableDecimal(8),
                NivelDeposito = r.GetNullableString(9),
                PesoPlatoAntesG = r.GetNullableDecimal(10),
                PesoPlatoDespuesG = r.GetNullableDecimal(11),
                DistanciaPresenciaMm = r.GetNullableInt(12),
                ImagenUrl = r.GetNullableString(13),
                CreatedAt = r.GetUtc(14),
            });
        }
        return list;
    }
}
