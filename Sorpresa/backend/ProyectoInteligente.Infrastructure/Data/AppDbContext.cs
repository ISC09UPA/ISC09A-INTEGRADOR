using LockerSmart.Domain.Entities;
using Microsoft.EntityFrameworkCore;

namespace LockerSmart.Infrastructure.Data;


public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<Locker> Lockers => Set<Locker>();
    public DbSet<Usuario> Usuarios => Set<Usuario>();
    public DbSet<Renta> Rentas => Set<Renta>();
    public DbSet<EventoDispositivo> EventosDispositivo => Set<EventoDispositivo>();
    public DbSet<ComandoDispositivo> ComandosDispositivo => Set<ComandoDispositivo>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<Usuario>(e =>
        {
            e.Property(u => u.Email).HasMaxLength(200);
            e.HasIndex(u => u.Email).IsUnique();
            e.Property(u => u.Rol).HasConversion<string>().HasMaxLength(20);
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
