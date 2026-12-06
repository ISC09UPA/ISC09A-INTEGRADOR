-- Alimentador Inteligente de Mascotas - esquema para Azure SQL Database (T-SQL)
-- Ejecútalo en la base de datos que creaste en Azure (Query editor del portal, SSMS o Azure Data Studio).
-- Se puede correr varias veces: crea lo que falta y actualiza una base hecha con la versión anterior.

IF OBJECT_ID('dbo.users', 'U') IS NULL
CREATE TABLE dbo.users (
    id            INT IDENTITY(1,1) PRIMARY KEY,
    name          NVARCHAR(100) NOT NULL,
    email         NVARCHAR(150) NOT NULL UNIQUE,
    password_hash NVARCHAR(255) NOT NULL,
    created_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
GO

IF OBJECT_ID('dbo.pets', 'U') IS NULL
CREATE TABLE dbo.pets (
    id           INT IDENTITY(1,1) PRIMARY KEY,
    user_id      INT           NOT NULL,
    name         NVARCHAR(100) NOT NULL,
    species      NVARCHAR(30)  NOT NULL,           -- perro, gato, conejo (las etiquetas de Custom Vision)
    breed        NVARCHAR(100) NULL,
    sex          NVARCHAR(10)  NULL,               -- macho, hembra
    birth_date   DATE          NULL,
    weight_kg    DECIMAL(5,2)  NULL,
    food_type    NVARCHAR(150) NULL,               -- tipo de alimentación
    daily_goal_g INT           NOT NULL DEFAULT 200,
    habitat      NVARCHAR(MAX) NULL,               -- capturado manualmente por el usuario
    notes        NVARCHAR(MAX) NULL,
    created_at   DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_pets_users FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE
);
GO

-- Raspberry Pi del alimentador. id = DEVICE_ID del .env de la Raspberry.
-- Se crea sola con el primer evento que llega; el usuario la vincula desde la app.
-- Guarda el último estado reportado (depósito y plato).
IF OBJECT_ID('dbo.devices', 'U') IS NULL
CREATE TABLE dbo.devices (
    id             NVARCHAR(64) PRIMARY KEY,
    user_id        INT          NULL,
    deposito_pct   DECIMAL(5,1) NULL,
    nivel_deposito VARCHAR(10)  NULL,               -- LLENO, MEDIO, BAJO, VACIO
    peso_plato_g   DECIMAL(7,1) NULL,
    last_seen_at   DATETIME2    NULL,
    created_at     DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_devices_users FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE SET NULL
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_devices_user')
CREATE UNIQUE INDEX UX_devices_user ON dbo.devices (user_id) WHERE user_id IS NOT NULL;   -- un alimentador por usuario
GO

-- Cada ciclo que reporta la Raspberry (sirva o no comida).
--   evento: DISPENSADO, PLATO_LLENO, DEPOSITO_BAJO, SIN_LECTURA_PLATO,
--           SIN_IDENTIFICACION, ERROR_CAMARA, ERROR_IDENTIFICACION
--   source: auto (la cámara identificó a la mascota) o manual (ALIMENTAR desde la app o la consola)
--   amount_g: gramos servidos = peso del plato después - antes (NULL si no hubo lectura)
--   pet_id: mascota del dueño con la especie identificada, o la que se eligió en la app; NULL si no se sabe
IF OBJECT_ID('dbo.feedings', 'U') IS NULL
CREATE TABLE dbo.feedings (
    id                     INT IDENTITY(1,1) PRIMARY KEY,
    pet_id                 INT           NULL,
    device_id              NVARCHAR(64)  NULL,
    evento                 VARCHAR(30)   NOT NULL DEFAULT 'DISPENSADO',
    amount_g               INT           NULL,
    source                 VARCHAR(10)   NOT NULL DEFAULT 'manual',
    especie                VARCHAR(20)   NULL,
    confianza              DECIMAL(4,3)  NULL,
    deposito_pct           DECIMAL(5,1)  NULL,
    nivel_deposito         VARCHAR(10)   NULL,
    peso_plato_antes_g     DECIMAL(7,1)  NULL,
    peso_plato_despues_g   DECIMAL(7,1)  NULL,
    distancia_presencia_mm INT           NULL,
    imagen_url             NVARCHAR(500) NULL,
    created_at             DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_feedings_source CHECK (source IN ('auto', 'manual')),
    CONSTRAINT FK_feedings_pets FOREIGN KEY (pet_id) REFERENCES dbo.pets(id) ON DELETE CASCADE,
    CONSTRAINT FK_feedings_devices FOREIGN KEY (device_id) REFERENCES dbo.devices(id)
);
GO

-- Base creada con la versión anterior: agrega las columnas nuevas
IF COL_LENGTH('dbo.feedings', 'device_id') IS NULL
BEGIN
    -- pet_id y amount_g pasan a aceptar NULL (hay que quitar antes el índice y la FK de pet_id)
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_feedings_pet_date')
        DROP INDEX IX_feedings_pet_date ON dbo.feedings;
    ALTER TABLE dbo.feedings DROP CONSTRAINT FK_feedings_pets;
    ALTER TABLE dbo.feedings ALTER COLUMN pet_id INT NULL;
    ALTER TABLE dbo.feedings ALTER COLUMN amount_g INT NULL;
    ALTER TABLE dbo.feedings ADD CONSTRAINT FK_feedings_pets
        FOREIGN KEY (pet_id) REFERENCES dbo.pets(id) ON DELETE CASCADE;
    ALTER TABLE dbo.feedings ADD
        device_id              NVARCHAR(64)  NULL CONSTRAINT FK_feedings_devices REFERENCES dbo.devices(id),
        evento                 VARCHAR(30)   NOT NULL CONSTRAINT DF_feedings_evento DEFAULT 'DISPENSADO',
        especie                VARCHAR(20)   NULL,
        confianza              DECIMAL(4,3)  NULL,
        deposito_pct           DECIMAL(5,1)  NULL,
        nivel_deposito         VARCHAR(10)   NULL,
        peso_plato_antes_g     DECIMAL(7,1)  NULL,
        peso_plato_despues_g   DECIMAL(7,1)  NULL,
        distancia_presencia_mm INT           NULL,
        imagen_url             NVARCHAR(500) NULL;
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_feedings_pet_date')
CREATE INDEX IX_feedings_pet_date ON dbo.feedings (pet_id, created_at DESC);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_feedings_device_date')
CREATE INDEX IX_feedings_device_date ON dbo.feedings (device_id, created_at DESC);
GO

-- Avisos de nivel del depósito (evento NIVEL_DEPOSITO de la Raspberry, lógica difusa)
IF OBJECT_ID('dbo.level_changes', 'U') IS NULL
CREATE TABLE dbo.level_changes (
    id             INT IDENTITY(1,1) PRIMARY KEY,
    device_id      NVARCHAR(64) NOT NULL,
    nivel          VARCHAR(10)  NOT NULL,           -- LLENO, MEDIO, BAJO, VACIO
    nivel_anterior VARCHAR(10)  NULL,
    alerta         BIT          NOT NULL DEFAULT 0, -- BAJO y VACIO
    deposito_pct   DECIMAL(5,1) NULL,
    created_at     DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_level_changes_devices FOREIGN KEY (device_id) REFERENCES dbo.devices(id) ON DELETE CASCADE
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_level_changes_device_date')
CREATE INDEX IX_level_changes_device_date ON dbo.level_changes (device_id, created_at DESC);
GO
