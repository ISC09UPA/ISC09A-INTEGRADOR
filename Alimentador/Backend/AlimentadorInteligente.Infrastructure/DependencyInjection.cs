using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Infrastructure.Daos;
using AlimentadorInteligente.Infrastructure.Data;
using AlimentadorInteligente.Infrastructure.Security;

namespace AlimentadorInteligente.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(this IServiceCollection services, IConfiguration config)
    {
        var connectionString = config.GetConnectionString("DefaultConnection")
            ?? throw new InvalidOperationException("Falta ConnectionStrings:DefaultConnection (cadena de Azure SQL).");

        services.AddSingleton(new SqlConnectionFactory(connectionString));

        services.AddScoped<IUserDao, UserDao>();
        services.AddScoped<IPetDao, PetDao>();
        services.AddScoped<IFeedingDao, FeedingDao>();

        services.Configure<JwtOptions>(config.GetSection("Jwt"));
        services.AddSingleton<IPasswordHasher, BcryptPasswordHasher>();
        services.AddSingleton<ITokenService, JwtTokenService>();

        return services;
    }
}
