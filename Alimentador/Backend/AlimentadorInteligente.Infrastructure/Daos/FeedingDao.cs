using System.Data;
using Microsoft.Data.SqlClient;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.Models;
using AlimentadorInteligente.Infrastructure.Data;

namespace AlimentadorInteligente.Infrastructure.Daos;

public class FeedingDao(SqlConnectionFactory factory) : IFeedingDao
{
    public async Task<Feeding> AddAsync(Feeding f)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"INSERT INTO feedings (pet_id, amount_g, source)
              OUTPUT INSERTED.id, INSERTED.created_at
              VALUES (@petId, @amount, @source)", cn);
        cmd.AddParam("@petId", f.PetId);
        cmd.AddParam("@amount", f.AmountG);
        cmd.AddParam("@source", f.Source);
        await using var r = await cmd.ExecuteReaderAsync();
        await r.ReadAsync();
        f.Id = r.GetInt32(0);
        f.CreatedAt = r.GetUtc(1);
        return f;
    }

    public async Task<IReadOnlyList<Feeding>> GetByPetAsync(int petId, string? source, int limit, int offset)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"SELECT id, pet_id, amount_g, source, created_at
              FROM feedings
              WHERE pet_id = @petId AND (@source IS NULL OR source = @source)
              ORDER BY created_at DESC, id DESC
              OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY", cn);
        cmd.AddParam("@petId", petId);
        cmd.Parameters.Add("@source", SqlDbType.VarChar, 10).Value = (object?)source ?? DBNull.Value;
        cmd.AddParam("@offset", offset);
        cmd.AddParam("@limit", limit);
        await using var r = await cmd.ExecuteReaderAsync();
        var list = new List<Feeding>();
        while (await r.ReadAsync())
        {
            list.Add(new Feeding
            {
                Id = r.GetInt32(0),
                PetId = r.GetInt32(1),
                AmountG = r.GetInt32(2),
                Source = r.GetString(3),
                CreatedAt = r.GetUtc(4),
            });
        }
        return list;
    }

    public async Task<TodayTotals> GetTodayAsync(int petId)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"SELECT COALESCE(SUM(amount_g), 0), COUNT(*)
              FROM feedings
              WHERE pet_id = @petId AND CAST(created_at AS DATE) = CAST(SYSUTCDATETIME() AS DATE)", cn);
        cmd.AddParam("@petId", petId);
        await using var r = await cmd.ExecuteReaderAsync();
        await r.ReadAsync();
        return new TodayTotals(r.GetInt32(0), r.GetInt32(1));
    }

    public async Task<IReadOnlyList<DailyTotal>> GetDailyTotalsAsync(int petId, int days)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"SELECT CAST(created_at AS DATE) AS day, SUM(amount_g) AS total
              FROM feedings
              WHERE pet_id = @petId AND CAST(created_at AS DATE) >= DATEADD(DAY, -(@days - 1), CAST(SYSUTCDATETIME() AS DATE))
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
            @"SELECT CAST(COALESCE(SUM(amount_g), 0) AS BIGINT),
                     COUNT(*),
                     COALESCE(SUM(CASE WHEN source = 'auto' THEN 1 ELSE 0 END), 0),
                     COALESCE(SUM(CASE WHEN source = 'manual' THEN 1 ELSE 0 END), 0),
                     COUNT(DISTINCT CAST(created_at AS DATE)),
                     MAX(created_at)
              FROM feedings
              WHERE pet_id = @petId", cn);
        cmd.AddParam("@petId", petId);
        await using var r = await cmd.ExecuteReaderAsync();
        await r.ReadAsync();
        return new FeedingSummary(
            r.GetInt64(0), r.GetInt32(1), r.GetInt32(2), r.GetInt32(3), r.GetInt32(4),
            r.IsDBNull(5) ? null : r.GetUtc(5));
    }
}
