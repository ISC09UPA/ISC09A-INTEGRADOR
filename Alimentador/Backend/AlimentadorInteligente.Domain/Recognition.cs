namespace AlimentadorInteligente.Domain;

public record Prediction(string TagName, double Probability);
public record Recognition(Guid Id, DateTimeOffset CreatedAt, string? Pet,
    double Confidence, int Matches, int TotalImages, List<List<Prediction>> Predictions,
    List<string> Images, int UserId = 0, string? DeviceId = null);
public record FeedCommand(Guid Id, string DeviceId, int Grams, DateTimeOffset RequestedAt);
