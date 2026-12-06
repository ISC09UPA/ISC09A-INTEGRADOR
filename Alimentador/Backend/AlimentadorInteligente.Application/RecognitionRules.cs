using AlimentadorInteligente.Domain;
namespace AlimentadorInteligente.Application;

public static class RecognitionRules
{
    public static readonly string[] Classes = ["perro", "gato", "conejo"];

    // Azure conserva las razas; el proyecto solo trabaja con las tres especies.
    public static List<Prediction> Normalize(IEnumerable<Prediction> predictions) => predictions
        .Where(p => double.IsFinite(p.Probability) && p.Probability is >= 0 and <= 1)
        .Select(p => new Prediction(p.TagName.Trim().ToLowerInvariant() switch
        {
            "chihuahua" or "pug" or "san_bernardo" or "husky" => "perro",
            var name => name
        }, p.Probability))
        .Where(p => Classes.Contains(p.TagName))
        .GroupBy(p => p.TagName)
        // No sumamos probabilidades de razas: conservamos la confianza mayor de cada foto.
        .Select(g => new Prediction(g.Key, g.Max(p => p.Probability)))
        .OrderByDescending(p => p.Probability).ToList();

    public static (string? Pet, double Confidence, int Matches) Compare(
        List<List<Prediction>> results, double minimumConfidence = 0.90, int minimumMatches = 3)
    {
        var winner = results.Select(Normalize).Where(p => p.Count > 0).Select(p => p[0])
            .GroupBy(p => p.TagName).OrderByDescending(g => g.Count())
            .ThenByDescending(g => g.Average(p => p.Probability)).FirstOrDefault();
        if (winner is null) return (null, 0, 0);
        var average = winner.Average(p => p.Probability);
        return (winner.Count() >= minimumMatches && average >= minimumConfidence ? winner.Key : null, average, winner.Count());
    }
}
