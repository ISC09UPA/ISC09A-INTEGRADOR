using AlimentadorInteligente.Domain;
namespace AlimentadorInteligente.Application;

public interface IAzureServices
{
    Dictionary<string, bool> ConfigurationStatus();
    Task<List<Prediction>> Predict(byte[] image, CancellationToken ct);
    Task Save(Recognition recognition, IReadOnlyList<byte[]> images, CancellationToken ct);
    Task<Recognition?> Find(Guid id, int userId, CancellationToken ct);
    Task<List<Recognition>> History(int userId, CancellationToken ct);
    Task<byte[]> Image(Guid id, int index, int userId, CancellationToken ct);
    Task Queue(FeedCommand command, CancellationToken ct);
    Task<byte[]> Map(CancellationToken ct);
    Task<string> Email(Recognition recognition, CancellationToken ct);
}

// El mensaje siempre es seguro para la terminal y la app: nunca incluye claves.
public class ServiceProblem(int status, string message) : Exception(message)
{
    public int Status { get; } = status;
}
