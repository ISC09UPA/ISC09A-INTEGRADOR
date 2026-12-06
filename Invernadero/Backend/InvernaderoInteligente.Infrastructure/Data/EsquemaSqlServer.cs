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
        -- Dentro de EXEC: si la base no tiene __EFMigrationsHistory, el lote no falla al compilarse
        IF OBJECT_ID(N'[__EFMigrationsHistory]', N'U') IS NOT NULL
            EXEC(N'IF NOT EXISTS (SELECT 1 FROM [__EFMigrationsHistory]
                                  WHERE [MigrationId] = N''20261123180000_AgregarDiagnosticos'')
                      INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
                      VALUES (N''20261123180000_AgregarDiagnosticos'', N''10.0.14'')');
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

    private const string Alertas = """
        IF OBJECT_ID(N'[Alertas]', N'U') IS NULL
        BEGIN
            CREATE TABLE [Alertas] (
                [Id] int NOT NULL IDENTITY(1, 1),
                [InvernaderoId] int NULL,
                [Tipo] nvarchar(40) NOT NULL,
                [Nivel] nvarchar(20) NOT NULL,
                [Titulo] nvarchar(120) NOT NULL,
                [Mensaje] nvarchar(400) NOT NULL,
                [Valor] float NULL,
                [FechaHora] datetime2 NOT NULL,
                [Leida] bit NOT NULL,
                [CorreoEnviado] bit NOT NULL,
                [PushEnviado] bit NOT NULL,
                CONSTRAINT [PK_Alertas] PRIMARY KEY ([Id])
            );
            EXEC(N'CREATE INDEX [IX_Alertas_FechaHora] ON [Alertas] ([FechaHora])');
            EXEC(N'CREATE INDEX [IX_Alertas_Tipo_InvernaderoId_FechaHora] ON [Alertas] ([Tipo], [InvernaderoId], [FechaHora])');
        END;
        IF OBJECT_ID(N'[DispositivosPush]', N'U') IS NULL
        BEGIN
            CREATE TABLE [DispositivosPush] (
                [Id] int NOT NULL IDENTITY(1, 1),
                [Token] nvarchar(200) NOT NULL,
                [Plataforma] nvarchar(20) NULL,
                [Usuario] nvarchar(120) NULL,
                [Activo] bit NOT NULL,
                [ActualizadoEn] datetime2 NOT NULL,
                CONSTRAINT [PK_DispositivosPush] PRIMARY KEY ([Id])
            );
            EXEC(N'CREATE UNIQUE INDEX [IX_DispositivosPush_Token] ON [DispositivosPush] ([Token])');
        END;
        """;

    /// <summary>
    /// Alertas por episodio y leídas por usuario. Al agregar ResueltaEn, todas las alertas que ya existían
    /// quedan resueltas (así se puede crear el índice de "una abierta por tipo" sin chocar con duplicados viejos).
    /// </summary>
    public const string AlertasEpisodios = """
        IF COL_LENGTH(N'Alertas', N'ResueltaEn') IS NULL
        BEGIN
            EXEC(N'ALTER TABLE [Alertas] ADD [ResueltaEn] datetime2 NULL');
            EXEC(N'UPDATE [Alertas] SET [ResueltaEn] = [FechaHora] WHERE [ResueltaEn] IS NULL');
        END;
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'UX_Alertas_Abierta' AND [object_id] = OBJECT_ID(N'[Alertas]'))
            EXEC(N'CREATE UNIQUE INDEX [UX_Alertas_Abierta] ON [Alertas] ([Tipo], [InvernaderoId]) WHERE [ResueltaEn] IS NULL');
        IF OBJECT_ID(N'[AlertasLeidas]', N'U') IS NULL
        BEGIN
            CREATE TABLE [AlertasLeidas] (
                [UsuarioId] int NOT NULL,
                [AlertaId] int NOT NULL,
                [LeidaEn] datetime2 NOT NULL,
                CONSTRAINT [PK_AlertasLeidas] PRIMARY KEY ([UsuarioId], [AlertaId]),
                CONSTRAINT [FK_AlertasLeidas_Usuarios_UsuarioId] FOREIGN KEY ([UsuarioId]) REFERENCES [Usuarios] ([Id]) ON DELETE CASCADE,
                CONSTRAINT [FK_AlertasLeidas_Alertas_AlertaId] FOREIGN KEY ([AlertaId]) REFERENCES [Alertas] ([Id]) ON DELETE CASCADE
            );
            EXEC(N'CREATE INDEX [IX_AlertasLeidas_AlertaId] ON [AlertasLeidas] ([AlertaId])');
        END;
        """;

    public const string Usuarios = """
        IF OBJECT_ID(N'[Usuarios]', N'U') IS NULL
        BEGIN
            CREATE TABLE [Usuarios] (
                [Id] int NOT NULL IDENTITY(1, 1),
                [Nombre] nvarchar(80) NOT NULL,
                [Email] nvarchar(120) NOT NULL,
                [PasswordHash] nvarchar(200) NOT NULL,
                [Rol] nvarchar(20) NOT NULL,
                [Activo] bit NOT NULL,
                [CreadoEn] datetime2 NOT NULL,
                [RecibirAlertas] bit NOT NULL CONSTRAINT [DF_Usuarios_RecibirAlertas] DEFAULT CAST(1 AS bit),
                [EmailVerificado] bit NOT NULL CONSTRAINT [DF_Usuarios_EmailVerificado] DEFAULT CAST(1 AS bit),
                [CodigoVerificacionHash] nvarchar(200) NULL,
                [CodigoVerificacionExpira] datetime2 NULL,
                [IntentosVerificacion] int NOT NULL CONSTRAINT [DF_Usuarios_IntentosVerificacion] DEFAULT 0,
                CONSTRAINT [PK_Usuarios] PRIMARY KEY ([Id]),
                CONSTRAINT [CK_Usuarios_Rol] CHECK ([Rol] IN (N'admin', N'operador', N'visitante'))
            );
            EXEC(N'CREATE UNIQUE INDEX [IX_Usuarios_Email] ON [Usuarios] ([Email])');
        END;
        -- Bases creadas antes de "alertas por usuario": se agrega la columna (todos quedan suscritos)
        IF COL_LENGTH(N'Usuarios', N'RecibirAlertas') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [RecibirAlertas] bit NOT NULL
                   CONSTRAINT [DF_Usuarios_RecibirAlertas] DEFAULT CAST(1 AS bit)');
        -- Verificación de correo: las cuentas que ya existían quedan verificadas (default 1 al agregar la columna)
        IF COL_LENGTH(N'Usuarios', N'EmailVerificado') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [EmailVerificado] bit NOT NULL
                   CONSTRAINT [DF_Usuarios_EmailVerificado] DEFAULT CAST(1 AS bit)');
        IF COL_LENGTH(N'Usuarios', N'CodigoVerificacionHash') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [CodigoVerificacionHash] nvarchar(200) NULL');
        IF COL_LENGTH(N'Usuarios', N'CodigoVerificacionExpira') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [CodigoVerificacionExpira] datetime2 NULL');
        IF COL_LENGTH(N'Usuarios', N'IntentosVerificacion') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [IntentosVerificacion] int NOT NULL
                   CONSTRAINT [DF_Usuarios_IntentosVerificacion] DEFAULT 0');
        -- Rol "visitante": el CHECK viejo (solo admin/operador) se reemplaza; si no existe se crea
        IF EXISTS (SELECT 1 FROM sys.check_constraints
                   WHERE [name] = N'CK_Usuarios_Rol' AND [parent_object_id] = OBJECT_ID(N'[Usuarios]')
                     AND [definition] NOT LIKE N'%visitante%')
            EXEC(N'ALTER TABLE [Usuarios] DROP CONSTRAINT [CK_Usuarios_Rol]');
        IF NOT EXISTS (SELECT 1 FROM sys.check_constraints
                       WHERE [name] = N'CK_Usuarios_Rol' AND [parent_object_id] = OBJECT_ID(N'[Usuarios]'))
            EXEC(N'ALTER TABLE [Usuarios] ADD CONSTRAINT [CK_Usuarios_Rol]
                   CHECK ([Rol] IN (N''admin'', N''operador'', N''visitante''))');
        """;

    /// <summary>Sello de seguridad, código de recuperación y dueño de cada teléfono para push.</summary>
    public const string SesionSegura = """
        IF COL_LENGTH(N'Usuarios', N'SelloSeguridad') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [SelloSeguridad] nvarchar(40) NOT NULL
                   CONSTRAINT [DF_Usuarios_SelloSeguridad] DEFAULT (REPLACE(CONVERT(nvarchar(40), NEWID()), N''-'', N''''))');
        IF COL_LENGTH(N'Usuarios', N'CodigoRecuperacionHash') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [CodigoRecuperacionHash] nvarchar(200) NULL');
        IF COL_LENGTH(N'Usuarios', N'CodigoRecuperacionExpira') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [CodigoRecuperacionExpira] datetime2 NULL');
        IF COL_LENGTH(N'Usuarios', N'IntentosRecuperacion') IS NULL
            EXEC(N'ALTER TABLE [Usuarios] ADD [IntentosRecuperacion] int NOT NULL
                   CONSTRAINT [DF_Usuarios_IntentosRecuperacion] DEFAULT 0');
        IF COL_LENGTH(N'DispositivosPush', N'UsuarioId') IS NULL
        BEGIN
            EXEC(N'ALTER TABLE [DispositivosPush] ADD [UsuarioId] int NULL');
            EXEC(N'CREATE INDEX [IX_DispositivosPush_UsuarioId] ON [DispositivosPush] ([UsuarioId])');
            EXEC(N'ALTER TABLE [DispositivosPush] ADD CONSTRAINT [FK_DispositivosPush_Usuarios_UsuarioId]
                   FOREIGN KEY ([UsuarioId]) REFERENCES [Usuarios] ([Id]) ON DELETE CASCADE');
        END;
        """;

    private const string FotosCamara = """
        IF OBJECT_ID(N'[FotosCamara]', N'U') IS NULL
        BEGIN
            CREATE TABLE [FotosCamara] (
                [Id] int NOT NULL IDENTITY(1, 1),
                [InvernaderoId] int NULL,
                [FechaHora] datetime2 NOT NULL,
                [ContentType] nvarchar(20) NOT NULL,
                [BlobNombre] nvarchar(200) NOT NULL,
                [Bytes] int NOT NULL,
                CONSTRAINT [PK_FotosCamara] PRIMARY KEY ([Id])
            );
            EXEC(N'CREATE INDEX [IX_FotosCamara_InvernaderoId_FechaHora] ON [FotosCamara] ([InvernaderoId], [FechaHora])');
        END;
        """;

    /// <summary>
    /// Las fotos pasan de Azure SQL a Blob Storage: las que estaban guardadas en SQL (las últimas 24 por
    /// invernadero, la Raspberry sube una nueva cada hora) se borran junto con la columna Imagen.
    /// </summary>
    private const string FotosEnBlob = """
        IF COL_LENGTH(N'FotosCamara', N'Imagen') IS NOT NULL
        BEGIN
            EXEC(N'DELETE FROM [FotosCamara]');
            EXEC(N'ALTER TABLE [FotosCamara] DROP COLUMN [Imagen]');
        END;
        IF COL_LENGTH(N'FotosCamara', N'BlobNombre') IS NULL
            EXEC(N'ALTER TABLE [FotosCamara] ADD [BlobNombre] nvarchar(200) NOT NULL
                   CONSTRAINT [DF_FotosCamara_BlobNombre] DEFAULT N''''');
        IF COL_LENGTH(N'FotosCamara', N'Bytes') IS NULL
            EXEC(N'ALTER TABLE [FotosCamara] ADD [Bytes] int NOT NULL CONSTRAINT [DF_FotosCamara_Bytes] DEFAULT 0');
        IF COL_LENGTH(N'Diagnosticos', N'FotoBlob') IS NULL
            EXEC(N'ALTER TABLE [Diagnosticos] ADD [FotoBlob] nvarchar(200) NULL');
        """;

    /// <summary>Llaves de la cola sin conexión de la app (Idempotency-Key): cada envío se hace una sola vez.</summary>
    private const string SolicitudesIdempotentes = """
        IF OBJECT_ID(N'[SolicitudesIdempotentes]', N'U') IS NULL
        BEGIN
            CREATE TABLE [SolicitudesIdempotentes] (
                [UsuarioId] int NOT NULL,
                [Clave] nvarchar(64) NOT NULL,
                [Ruta] nvarchar(120) NOT NULL,
                [Status] int NOT NULL,
                [ContentType] nvarchar(100) NULL,
                [Cuerpo] nvarchar(max) NULL,
                [Fecha] datetime2 NOT NULL,
                CONSTRAINT [PK_SolicitudesIdempotentes] PRIMARY KEY ([UsuarioId], [Clave])
            );
            EXEC(N'CREATE INDEX [IX_SolicitudesIdempotentes_Fecha] ON [SolicitudesIdempotentes] ([Fecha])');
        END;
        """;

    public const string BitacoraComandos = """
        IF OBJECT_ID(N'[BitacoraComandos]', N'U') IS NULL
        BEGIN
            CREATE TABLE [BitacoraComandos] (
                [Id] int NOT NULL IDENTITY(1, 1),
                [FechaHora] datetime2 NOT NULL,
                [UsuarioId] int NULL,
                [Usuario] nvarchar(80) NULL,
                [Rol] nvarchar(20) NULL,
                [Accion] nvarchar(30) NOT NULL,
                [Parametros] nvarchar(200) NULL,
                [Origen] nvarchar(10) NOT NULL,
                [Resultado] nvarchar(20) NOT NULL,
                [Status] int NULL,
                [Mensaje] nvarchar(300) NULL,
                CONSTRAINT [PK_BitacoraComandos] PRIMARY KEY ([Id])
            );
        END;
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_BitacoraComandos_FechaHora'
                       AND [object_id] = OBJECT_ID(N'[BitacoraComandos]'))
            EXEC(N'CREATE INDEX [IX_BitacoraComandos_FechaHora] ON [BitacoraComandos] ([FechaHora])');
        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE [name] = N'IX_BitacoraComandos_Accion_Resultado_FechaHora'
                       AND [object_id] = OBJECT_ID(N'[BitacoraComandos]'))
            EXEC(N'CREATE INDEX [IX_BitacoraComandos_Accion_Resultado_FechaHora]
                   ON [BitacoraComandos] ([Accion], [Resultado], [FechaHora])');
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

        try
        {
            await db.Database.ExecuteSqlRawAsync(Alertas, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudieron verificar las tablas Alertas y DispositivosPush en Azure SQL");
        }

        try
        {
            await db.Database.ExecuteSqlRawAsync(Usuarios, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudo verificar la tabla Usuarios en Azure SQL");
        }

        try
        {
            await db.Database.ExecuteSqlRawAsync(SesionSegura, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudieron verificar las columnas de sesión segura en Azure SQL");
        }

        try
        {
            // Después de Usuarios: AlertasLeidas tiene llave foránea a las dos tablas
            await db.Database.ExecuteSqlRawAsync(AlertasEpisodios, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudieron verificar las alertas por episodio y AlertasLeidas en Azure SQL");
        }

        try
        {
            await db.Database.ExecuteSqlRawAsync(FotosCamara, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudo verificar la tabla FotosCamara en Azure SQL");
        }

        try
        {
            // Después de FotosCamara y Diagnosticos
            await db.Database.ExecuteSqlRawAsync(FotosEnBlob, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudieron pasar las fotos de Azure SQL a Blob (columnas de FotosCamara y Diagnosticos)");
        }

        try
        {
            await db.Database.ExecuteSqlRawAsync(BitacoraComandos, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudo verificar la tabla BitacoraComandos en Azure SQL");
        }

        try
        {
            await db.Database.ExecuteSqlRawAsync(SolicitudesIdempotentes, ct);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "No se pudo verificar la tabla SolicitudesIdempotentes en Azure SQL");
        }
    }
}
