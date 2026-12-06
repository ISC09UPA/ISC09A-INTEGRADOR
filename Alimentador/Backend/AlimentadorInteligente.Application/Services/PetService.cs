using AlimentadorInteligente.Application.Exceptions;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Application.Mappers;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Domain.DTOs;
using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Application.Services;

public class PetService(IPetDao pets) : IPetService
{
    public async Task<IReadOnlyList<PetDto>> GetAllAsync(int userId)
        => (await pets.GetByUserAsync(userId)).Select(p => p.ToDto()).ToList();

    public async Task<PetDto> CreateAsync(int userId, PetRequestDto request)
    {
        var pet = Build(request);
        pet.UserId = userId;
        var id = await pets.CreateAsync(pet);
        var created = await pets.GetByIdAsync(id) ?? throw new InvalidOperationException("No se pudo leer la mascota creada");
        return created.ToDto();
    }

    public async Task<PetDto> UpdateAsync(int userId, int petId, PetRequestDto request)
    {
        await GetOwnedAsync(userId, petId);

        var pet = Build(request);
        pet.Id = petId;
        pet.UserId = userId;
        if (!await pets.UpdateAsync(pet)) throw AppException.NotFound("Mascota no encontrada");

        var updated = await pets.GetByIdAsync(petId) ?? throw AppException.NotFound("Mascota no encontrada");
        return updated.ToDto();
    }

    public async Task DeleteAsync(int userId, int petId)
    {
        if (!await pets.DeleteAsync(petId, userId))
            throw AppException.NotFound("Mascota no encontrada");
    }

    private async Task GetOwnedAsync(int userId, int petId)
    {
        var pet = await pets.GetByIdAsync(petId);
        if (pet is null || pet.UserId != userId) throw AppException.NotFound("Mascota no encontrada");
    }

    private static Pet Build(PetRequestDto r)
    {
        var name = Clean(r.Name);
        var species = Clean(r.Species);
        if (name is null || species is null)
            throw AppException.BadRequest("Nombre y especie son obligatorios");
        species = species.ToLowerInvariant();
        if (!PetSpecies.IsValid(species))
            throw AppException.BadRequest("La especie debe ser perro, gato o conejo (las que reconoce la cámara)");

        var goal = r.DailyGoalG ?? 200;
        if (goal <= 0) throw AppException.BadRequest("La meta diaria debe ser mayor a 0");
        if (r.WeightKg.HasValue && r.WeightKg.Value <= 0) throw AppException.BadRequest("Peso inválido");

        return new Pet
        {
            Name = name,
            Species = species,
            Breed = Clean(r.Breed),
            Sex = Clean(r.Sex),
            BirthDate = r.BirthDate,
            WeightKg = r.WeightKg,
            FoodType = Clean(r.FoodType),
            DailyGoalG = goal,
            Habitat = Clean(r.Habitat),
            Notes = Clean(r.Notes),
        };
    }

    private static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();
}
