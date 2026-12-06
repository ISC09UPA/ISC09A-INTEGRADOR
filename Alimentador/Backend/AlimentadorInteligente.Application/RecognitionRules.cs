using AlimentadorInteligente.Domain;
namespace AlimentadorInteligente.Application;

// Una imagen puede salir borrosa: aceptamos tres coincidencias de cuatro.
public static class RecognitionRules
{
    public static readonly string[] Classes = ["gato", "conejo", "chihuahua", "pug", "san_bernardo", "husky"];

    public static (string? Pet, double Confidence, int Matches) Compare(
        List<List<Prediction>> results, double minimumConfidence = 0.90, int minimumMatches = 3)
    {
        var winner = results.Where(p => p.Count > 0)
            .Select(p => p.OrderByDescending(x => x.Probability).First())
            .Where(p => Classes.Contains(p.TagName))
            .GroupBy(p => p.TagName)
            .OrderByDescending(g => g.Count())
            .ThenByDescending(g => g.Average(p => p.Probability)).FirstOrDefault();
        if (winner is null) return (null, 0, 0);
        var average = winner.Average(p => p.Probability);
        var confirmed = winner.Count() >= minimumMatches && average >= minimumConfidence;
        return (confirmed ? winner.Key : null, average, winner.Count());
    }
}
