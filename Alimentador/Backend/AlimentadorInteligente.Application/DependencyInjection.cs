using Microsoft.Extensions.DependencyInjection;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Application.Services;

namespace AlimentadorInteligente.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<IPetService, PetService>();
        services.AddScoped<IFeedingService, FeedingService>();
        return services;
    }
}
