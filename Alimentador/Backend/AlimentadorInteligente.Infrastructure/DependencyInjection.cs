using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using AlimentadorInteligente.Application.Interfaces;
using AlimentadorInteligente.Domain.DAOs;
using AlimentadorInteligente.Infrastructure.Daos;
using AlimentadorInteligente.Infrastructure.Data;
using AlimentadorInteligente.Infrastructure.Messaging;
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
        services.AddScoped<IDeviceDao, DeviceDao>();
        services.AddScoped<ILevelChangeDao, LevelChangeDao>();

        services.Configure<JwtOptions>(config.GetSection("Jwt"));
        services.AddSingleton<IPasswordHasher, BcryptPasswordHasher>();
        services.AddSingleton<ITokenService, JwtTokenService>();

        // Azure Service Bus: eventos de la Raspberry (entrada) y órdenes de la app (salida)
        services.Configure<ServiceBusOptions>(config.GetSection("ServiceBus"));
        services.AddSingleton<ServiceBusConnection>();
        services.AddSingleton<IDeviceCommandSender, ServiceBusCommandSender>();
        services.AddHostedService<ServiceBusEventListener>();

        return services;
    }
}
