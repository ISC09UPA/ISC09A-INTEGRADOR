using AlimentadorInteligente.Domain.DTOs;
using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Application.Mappers;

public static class DtoMappers
{
    public static UserDto ToDto(this User u) => new(u.Id, u.Name, u.Email);

    public static PetDto ToDto(this Pet p) => new(
        p.Id, p.Name, p.Species, p.Breed, p.Sex, p.BirthDate, p.WeightKg, p.FoodType,
        p.DailyGoalG, p.PortionG, p.Habitat, p.Notes, p.CreatedAt);

    public static FeedingDto ToDto(this Feeding f) => new(f.Id, f.AmountG, f.Source, f.CreatedAt);
}
