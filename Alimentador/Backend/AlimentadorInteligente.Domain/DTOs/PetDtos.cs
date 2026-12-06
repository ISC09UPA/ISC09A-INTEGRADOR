namespace AlimentadorInteligente.Domain.DTOs;

// Lo que manda el formulario del front (insertar / actualizar)
public record PetRequestDto(
    string? Name,
    string? Species,
    string? Breed,
    string? Sex,
    DateOnly? BirthDate,
    decimal? WeightKg,
    string? FoodType,
    int? DailyGoalG,
    int? PortionG,
    string? Habitat,
    string? Notes);

// Lo que regresa la API
public record PetDto(
    int Id,
    string Name,
    string Species,
    string? Breed,
    string? Sex,
    DateOnly? BirthDate,
    decimal? WeightKg,
    string? FoodType,
    int DailyGoalG,
    int PortionG,
    string? Habitat,
    string? Notes,
    DateTime CreatedAt);
