using AlimentadorInteligente.Domain.DTOs;
using AlimentadorInteligente.Domain.Models;

namespace AlimentadorInteligente.Application.Mappers;

public static class DtoMappers
{
    public static UserDto ToDto(this User u) => new(u.Id, u.Name, u.Email);

    public static PetDto ToDto(this Pet p) => new(
        p.Id, p.Name, p.Species, p.Breed, p.Sex, p.BirthDate, p.WeightKg, p.FoodType,
        p.DailyGoalG, p.Habitat, p.Notes, p.CreatedAt);

    public static FeedingDto ToDto(this Feeding f) => new(
        f.Id, f.PetId, f.Evento, f.AmountG, f.Source, f.Especie, f.Confianza, f.NivelDeposito, f.DepositoPct,
        f.PesoPlatoAntesG, f.PesoPlatoDespuesG, f.ImagenUrl, f.CreatedAt);

    public static DeviceDto ToDto(this Device d) => new(
        d.Id, d.NivelDeposito, d.DepositoPct, d.PesoPlatoG, DepositLevel.IsAlert(d.NivelDeposito), d.LastSeenAt, d.CreatedAt);

    public static LevelChangeDto ToDto(this LevelChange l) => new(
        l.Id, l.Nivel, l.NivelAnterior, l.Alerta, l.DepositoPct, l.CreatedAt);
}
