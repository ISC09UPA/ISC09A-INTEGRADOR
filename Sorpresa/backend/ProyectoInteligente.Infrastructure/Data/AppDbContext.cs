using LockerSmart.Domain.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace LockerSmart.Infrastructure.Data;


public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Locker> Lockers => Set<Locker>();
    public DbSet<Usuario> Usuarios => Set<Usuario>();
    public DbSet<Renta> Rentas => Set<Renta>();
    public DbSet<EventoDispositivo> EventosDispositivo => Set<EventoDispositivo>();
    public DbSet<ComandoDispositivo> ComandosDispositivo => Set<ComandoDispositivo>();

    /// <summary>
    /// Todas las fechas se guardan en UTC; SQL Server no conserva el "Kind", así que al leer
    /// se marca como UTC para que el JSON lleve "Z" y la app muestre la hora local correcta.
    /// </summary>
    protected override void ConfigureConventions(ModelConfigurationBuilder c)
    {
        c.Properties<DateTime>().HaveConversion<FechaUtcConverter>();
        c.Properties<DateTime?>().HaveConversion<FechaUtcNullableConverter>();
    }

    private sealed class FechaUtcConverter() : ValueConverter<DateTime, DateTime>(
        v => v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : v,
        v => DateTime.SpecifyKind(v, DateTimeKind.Utc));

    private sealed class FechaUtcNullableConverter() : ValueConverter<DateTime?, DateTime?>(
        v => v.HasValue && v.Value.Kind == DateTimeKind.Local ? v.Value.ToUniversalTime() : v,
        v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : v);

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Usuario>(e =>
        {
            e.Property(u => u.Email).HasMaxLength(200);
            e.HasIndex(u => u.Email).IsUnique();
            e.Property(u => u.Rol).HasConversion<string>().HasMaxLength(20);
            e.Property(u => u.PushToken).HasMaxLength(200);
            e.Property(u => u.ResetCodigoHash).HasMaxLength(100);
        });
        b.Entity<Locker>(e =>
        {
            e.Property(l => l.Codigo).HasMaxLength(20);
            e.HasIndex(l => l.Codigo).IsUnique();
            e.Property(l => l.Estado).HasConversion<string>().HasMaxLength(20);
        });
        b.Entity<Renta>(e =>
        {
            e.Property(r => r.Estado)
                .HasConversion<string>()
                .HasMaxLength(20);

            e.HasOne<Usuario>()
                .WithMany()
                .HasForeignKey(r => r.UsuarioId)
                .OnDelete(DeleteBehavior.Restrict);

            e.HasOne<Locker>()
                .WithMany()
                .HasForeignKey(r => r.LockerId)
                .OnDelete(DeleteBehavior.Restrict);

            e.HasIndex(r => r.UsuarioId);
            e.HasIndex(r => r.LockerId);
            e.Property(r => r.Costo).HasPrecision(10, 2);
            e.Property(r => r.NotaAdministrador).HasMaxLength(500);
            e.Property(r => r.ClaveIdempotencia).HasMaxLength(100);
            e.HasIndex(r => new { r.UsuarioId, r.ClaveIdempotencia })
                .IsUnique()
                .HasFilter("[ClaveIdempotencia] IS NOT NULL");
        });
        b.Entity<ComandoDispositivo>(e =>
        {
            e.Property(x => x.CommandId).HasMaxLength(100).IsRequired();
            e.HasIndex(x => x.CommandId).IsUnique();
            e.Property(x => x.LockerCodigo).HasMaxLength(20).IsRequired();
            e.Property(x => x.Accion).HasMaxLength(30).IsRequired();
            e.Property(x => x.Estado).HasConversion<string>().HasMaxLength(20);
            e.Property(x => x.Motivo).HasMaxLength(500);
            e.Property(x => x.RespuestaDispositivo).HasMaxLength(1000);
            e.HasIndex(x => x.UsuarioId);
            e.HasIndex(x => x.RentaId)
                .IsUnique()
                .HasDatabaseName("IX_ComandosDispositivo_RentaId_Activo")
                .HasFilter("[RentaId] IS NOT NULL AND [Estado] IN (N'Pendiente', N'Enviado')");
        });
        b.Entity<EventoDispositivo>(e =>
        {
            e.Property(x => x.EventId)
                .HasMaxLength(100)
                .IsRequired();

            e.Property(x => x.LockerCodigo)
                .HasMaxLength(20)
                .IsRequired();

            e.Property(x => x.Tipo)
                .HasMaxLength(50)
                .IsRequired();

            e.HasIndex(x => x.EventId)
                .IsUnique();
        });
    }
}
