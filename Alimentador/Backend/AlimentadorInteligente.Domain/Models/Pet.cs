namespace AlimentadorInteligente.Domain.Models;

public class Pet
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Species { get; set; } = string.Empty;   // perro, gato, otro
    public string? Breed { get; set; }
    public string? Sex { get; set; }                       // macho, hembra
    public DateOnly? BirthDate { get; set; }
    public decimal? WeightKg { get; set; }
    public string? FoodType { get; set; }                  // tipo de alimentación
    public int DailyGoalG { get; set; } = 200;             // meta diaria en gramos
    public int PortionG { get; set; } = 50;                // porción por servida
    public string? Habitat { get; set; }                   // capturado manualmente
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; }
}
