using LockerSmart.Domain.Entities;
using LockerSmart.Domain.Enums;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace LockerSmart.Infrastructure.Data;

public static class DatabaseInitializer
{
    /// <summary>
    /// Aplica las migraciones pendientes (Azure SQL) al arrancar. Se activa con
    /// DatabaseInitializer:AplicarMigraciones=true; no aplica a otros motores (pruebas con SQLite).
    /// </summary>
    public static async Task AplicarMigracionesAsync(IServiceProvider services)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        if (!db.Database.IsSqlServer()) return;
        var pendientes = (await db.Database.GetPendingMigrationsAsync()).ToList();
        if (pendientes.Count == 0) return;
        scope.ServiceProvider.GetRequiredService<ILoggerFactory>().CreateLogger(nameof(DatabaseInitializer))
            .LogInformation("Aplicando migraciones: {Migraciones}", string.Join(", ", pendientes));
        await db.Database.MigrateAsync();
    }

    /// <summary>Siembra los datos iniciales (lockers y administrador).</summary>
    public static async Task InitializeAsync(IServiceProvider services, IConfiguration config)
    {
        using var scope = services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var logger = scope.ServiceProvider.GetRequiredService<ILoggerFactory>()
            .CreateLogger(typeof(DatabaseInitializer).FullName ?? nameof(DatabaseInitializer));

        var username = (config["Admin:Username"] ?? "lockeradmin")
            .Trim()
            .ToLowerInvariant();

        var password = config["Admin:Password"]
            ?? throw new InvalidOperationException(
                "No se configuró Admin:Password en User Secrets.");

        try
        {
            if (!await db.Lockers.AnyAsync())
            {
                db.Lockers.AddRange(
                    new Locker { Codigo = "L-01", PesoMaximoKg = 10 },
                    new Locker { Codigo = "L-02", PesoMaximoKg = 10 },
                    new Locker { Codigo = "L-03", PesoMaximoKg = 20 });
            }

            var admin = await db.Usuarios.FirstOrDefaultAsync(
                u => u.Email == username);

            if (admin is null)
            {
                db.Usuarios.Add(new Usuario
                {
                    Nombre = "Administrador de pruebas",
                    Email = username,
                    Rol = Rol.Administrador,
                    PasswordHash = BCrypt.Net.BCrypt.HashPassword(password)
                });
            }

            await db.SaveChangesAsync();
        }
        catch (Exception ex) when (ex is SqlException or DbUpdateException)
        {
            logger.LogWarning(ex, "No se pudo completar la siembra inicial.");
            throw;
        }
    }
}
