using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace InvernaderoInteligente.Infrastructure.Data;

/// <summary>
/// Crea en Azure SQL lo que agregaron las migraciones posteriores a InitialCreate, sin depender
/// de cómo se creó la base (el workflow de despliegue no corre "dotnet ef database update").
/// Cada sentencia revisa antes si ya existe, así que se puede ejecutar en cada arranque.
/// </summary>
public static class EsquemaSqlServer
{
    private const string Diagnosticos = """
        IF OBJECT_ID(N'[Diagnosticos]', N'U') IS NULL
        BEGIN
            CREATE TABLE [Diagnosticos] (
                [Id] int NOT NULL IDENTITY(1, 1),
                [InvernaderoId] int NULL,
                [FechaHora] datetime2 NOT NULL,
                [Especie] nvarchar(60) NULL,
                [ProbabilidadEspecie] float NULL,
                [Estado] nvarchar(60) NULL,
                [ProbabilidadEstado] float NULL,
                [HumedadSuelo] float NULL,
                [Nivel] nvarchar(20) NOT NULL,
                [Recomendacion] nvarchar(300) NOT NULL,
                [Origen] nvarchar(20) NOT NULL,
                CONSTRAINT [PK_Diagnosticos] PRIMARY KEY ([Id])
            );
            EXEC(N'CREATE INDEX [IX_Diagnosticos_FechaHora] ON [Diagnosticos] ([FechaHora])');
            EXEC(N'CREATE INDEX [IX_Diagnosticos_InvernaderoId] ON [Diagnosticos] ([InvernaderoId])');
        END;
        IF OBJECT_ID(N'[__EFMigrationsHistory]', N'U') IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM [__EFMigrationsHistory]
                            WHERE [MigrationId] = N'20261123180000_AgregarDiagnosticos')
            INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
            VALUES (N'20261123180000_AgregarDiagnosticos', N'10.0.14');
        """;

    private const string Mediciones = """
        IF OBJECT_ID(N'[Mediciones]', N'U') IS NULL
        BEGIN
            CREATE TABLE [Mediciones] (
                [Id] int NOT NULL IDENTITY(1, 1),
                [InvernaderoId] int NULL,
                [Fecha] datetime2 NOT NULL,
                [AlturaCm] float NOT NULL,
                [Hojas] int NOT NULL,
                [Observaciones] nvarchar(200) NULL,
                [CreadaEn] datetime2 NOT NULL,
                CONSTRAINT [PK_Mediciones] PRIMARY KEY ([Id])
            );
            EXEC(N'CREATE UNIQUE INDEX [IX_Mediciones_InvernaderoId_Fecha] ON [Mediciones] ([InvernaderoId], [Fecha]) WHERE [InvernaderoId] IS NOT NULL');
        END;
        """;

    public static async Task AsegurarAsync(InvernaderoDbContext db, ILogger logger, CancellationToken ct = default)
    {
        try
        {
            await db.Database.ExecuteSqlRawAsync(Diagnosticos, ct);
        }
        catch (Exception ex)
        {
            // No se detiene la API: lecturas y riegos siguen funcionando aunque falle esto
            logger.LogError(ex, "No se pudo verificar la tabla Diagnosticos en Azure SQL");
        }

        try
        {
            await db.Database.ExecuteSqlRawAsync(Mediciones, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudo verificar la tabla Mediciones en Azure SQL");
        }
    }
}
