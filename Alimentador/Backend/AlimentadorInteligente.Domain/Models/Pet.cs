namespace AlimentadorInteligente.Domain.Models;

// Especies que reconoce la cámara (Custom Vision en alimentador_inteligente.py)
public static class PetSpecies
{
    public const string Perro = "perro";
    public const string Gato = "gato";
    public const string Conejo = "conejo";

    public static bool IsValid(string? value) => value is Perro or Gato or Conejo;
}

public class Pet
{
    public int Id { get; set; }
    public int UserId { get; set; }
    public string Name { get; set; } = string.Empty;
    public string Species { get; set; } = string.Empty;   // perro, gato, conejo (etiquetas de Custom Vision)
    public string? Breed { get; set; }
    public string? Sex { get; set; }                       // macho, hembra
    public DateOnly? BirthDate { get; set; }
    public decimal? WeightKg { get; set; }
    public string? FoodType { get; set; }                  // tipo de alimentación
    public int DailyGoalG { get; set; } = 200;             // meta diaria en gramos
    public string? Habitat { get; set; }                   // capturado manualmente
    public string? Notes { get; set; }
    public DateTime CreatedAt { get; set; }
}
