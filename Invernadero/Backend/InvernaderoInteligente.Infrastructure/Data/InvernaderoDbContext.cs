using Microsoft.EntityFrameworkCore;
using InvernaderoInteligente.Domain.Entities;

namespace InvernaderoInteligente.Infrastructure.Data;

public class InvernaderoDbContext : DbContext
{
    public InvernaderoDbContext(DbContextOptions<InvernaderoDbContext> options) : base(options) { }

    public DbSet<LecturaSensor> Lecturas => Set<LecturaSensor>();
    public DbSet<Riego> Riegos => Set<Riego>();
    public DbSet<Diagnostico> Diagnosticos => Set<Diagnostico>();
    public DbSet<Medicion> Mediciones => Set<Medicion>();
    public DbSet<Alerta> Alertas => Set<Alerta>();
    public DbSet<DispositivoPush> DispositivosPush => Set<DispositivoPush>();
    public DbSet<Usuario> Usuarios => Set<Usuario>();
    public DbSet<FotoCamara> FotosCamara => Set<FotoCamara>();
    public DbSet<BitacoraComando> BitacoraComandos => Set<BitacoraComando>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<LecturaSensor>(e =>
        {
            e.ToTable("LecturasSensor");
            // Una misma lectura no puede guardarse dos veces (reintentos de la Function)
            e.HasIndex(x => new { x.SensorId, x.Tipo, x.FechaHora }).IsUnique();
            e.HasIndex(x => x.FechaHora);
        });

        modelBuilder.Entity<Riego>(e =>
        {
            e.ToTable("Riegos");
            e.HasIndex(x => x.FechaHoraInicio);
            e.HasIndex(x => new { x.InvernaderoId, x.Zona });
            // Un mismo riego no puede guardarse dos veces (reintentos de la Function)
            e.HasIndex(x => new { x.InvernaderoId, x.Zona, x.FechaHoraInicio }).IsUnique();
        });

        modelBuilder.Entity<Diagnostico>(e =>
        {
            e.ToTable("Diagnosticos");
            e.HasIndex(x => x.FechaHora);
            e.HasIndex(x => x.InvernaderoId);
        });

        modelBuilder.Entity<Medicion>(e =>
        {
            e.ToTable("Mediciones");
            // Una medición por día y invernadero
            e.HasIndex(x => new { x.InvernaderoId, x.Fecha }).IsUnique();
        });

        modelBuilder.Entity<Alerta>(e =>
        {
            e.ToTable("Alertas");
            e.HasIndex(x => x.FechaHora);
            e.HasIndex(x => new { x.Tipo, x.InvernaderoId, x.FechaHora });
        });

        modelBuilder.Entity<DispositivoPush>(e =>
        {
            e.ToTable("DispositivosPush");
            e.HasIndex(x => x.Token).IsUnique();
        });

        modelBuilder.Entity<FotoCamara>(e =>
        {
            e.ToTable("FotosCamara");
            e.HasIndex(x => new { x.InvernaderoId, x.FechaHora });
        });

        modelBuilder.Entity<Usuario>(e =>
        {
            e.ToTable("Usuarios");
            e.HasIndex(x => x.Email).IsUnique();
            // Default 1 en la base; el sentinel true hace que un false explícito sí se guarde al insertar
            e.Property(x => x.RecibirAlertas).HasDefaultValue(true).HasSentinel(true);
            // Igual que RecibirAlertas: los usuarios previos quedan verificados; el registro guarda false
            e.Property(x => x.EmailVerificado).HasDefaultValue(true).HasSentinel(true);
            e.Property(x => x.IntentosVerificacion).HasDefaultValue(0);
        });

        modelBuilder.Entity<BitacoraComando>(e =>
        {
            e.ToTable("BitacoraComandos");
            e.HasIndex(x => x.FechaHora);
            e.HasIndex(x => new { x.Accion, x.Resultado, x.FechaHora });
        });
    }
}
