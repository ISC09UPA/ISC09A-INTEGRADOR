using Microsoft.Data.SqlClient;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.Models;
using AlimentadorInteligente.Infrastructure.Data;

namespace AlimentadorInteligente.Infrastructure.Daos;

public class PetDao(SqlConnectionFactory factory) : IPetDao
{
    private const string Columns =
        "id, user_id, name, species, breed, sex, birth_date, weight_kg, food_type, daily_goal_g, portion_g, habitat, notes, created_at";

    public async Task<IReadOnlyList<Pet>> GetByUserAsync(int userId)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand($"SELECT {Columns} FROM pets WHERE user_id = @userId ORDER BY id", cn);
        cmd.AddParam("@userId", userId);
        await using var r = await cmd.ExecuteReaderAsync();
        var list = new List<Pet>();
        while (await r.ReadAsync()) list.Add(Map(r));
        return list;
    }

    public async Task<Pet?> GetByIdAsync(int id)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand($"SELECT {Columns} FROM pets WHERE id = @id", cn);
        cmd.AddParam("@id", id);
        await using var r = await cmd.ExecuteReaderAsync();
        return await r.ReadAsync() ? Map(r) : null;
    }

    public async Task<int> CreateAsync(Pet p)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"INSERT INTO pets (user_id, name, species, breed, sex, birth_date, weight_kg, food_type, daily_goal_g, portion_g, habitat, notes)
              OUTPUT INSERTED.id
              VALUES (@userId, @name, @species, @breed, @sex, @birthDate, @weightKg, @foodType, @goal, @portion, @habitat, @notes)", cn);
        cmd.AddParam("@userId", p.UserId);
        AddPetParams(cmd, p);
        return Convert.ToInt32(await cmd.ExecuteScalarAsync());
    }

    public async Task<bool> UpdateAsync(Pet p)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand(
            @"UPDATE pets SET name = @name, species = @species, breed = @breed, sex = @sex, birth_date = @birthDate,
                              weight_kg = @weightKg, food_type = @foodType, daily_goal_g = @goal, portion_g = @portion,
                              habitat = @habitat, notes = @notes
              WHERE id = @id AND user_id = @userId", cn);
        cmd.AddParam("@id", p.Id);
        cmd.AddParam("@userId", p.UserId);
        AddPetParams(cmd, p);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    public async Task<bool> DeleteAsync(int id, int userId)
    {
        await using var cn = await factory.OpenAsync();
        await using var cmd = new SqlCommand("DELETE FROM pets WHERE id = @id AND user_id = @userId", cn);
        cmd.AddParam("@id", id);
        cmd.AddParam("@userId", userId);
        return await cmd.ExecuteNonQueryAsync() > 0;
    }

    private static void AddPetParams(SqlCommand cmd, Pet p)
    {
        cmd.AddParam("@name", p.Name);
        cmd.AddParam("@species", p.Species);
        cmd.AddParam("@breed", p.Breed);
        cmd.AddParam("@sex", p.Sex);
        cmd.AddParam("@birthDate", p.BirthDate);
        cmd.AddParam("@weightKg", p.WeightKg);
        cmd.AddParam("@foodType", p.FoodType);
        cmd.AddParam("@goal", p.DailyGoalG);
        cmd.AddParam("@portion", p.PortionG);
        cmd.AddParam("@habitat", p.Habitat);
        cmd.AddParam("@notes", p.Notes);
    }

    private static Pet Map(SqlDataReader r) => new()
    {
        Id = r.GetInt32(0),
        UserId = r.GetInt32(1),
        Name = r.GetString(2),
        Species = r.GetString(3),
        Breed = r.GetNullableString(4),
        Sex = r.GetNullableString(5),
        BirthDate = r.IsDBNull(6) ? null : DateOnly.FromDateTime(r.GetDateTime(6)),
        WeightKg = r.IsDBNull(7) ? null : r.GetDecimal(7),
        FoodType = r.GetNullableString(8),
        DailyGoalG = r.GetInt32(9),
        PortionG = r.GetInt32(10),
        Habitat = r.GetNullableString(11),
        Notes = r.GetNullableString(12),
        CreatedAt = r.GetUtc(13),
    };
}
