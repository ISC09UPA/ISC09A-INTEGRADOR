-- Alimentador Inteligente de Mascotas - esquema para Azure SQL Database (T-SQL)
-- Ejecútalo en la base de datos que creaste en Azure (Query editor del portal, SSMS o Azure Data Studio).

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
    species      NVARCHAR(30)  NOT NULL,           -- perro, gato, otro
    breed        NVARCHAR(100) NULL,
    sex          NVARCHAR(10)  NULL,               -- macho, hembra
    birth_date   DATE          NULL,
    weight_kg    DECIMAL(5,2)  NULL,
    food_type    NVARCHAR(150) NULL,               -- tipo de alimentación
    daily_goal_g INT           NOT NULL DEFAULT 200,
    portion_g    INT           NOT NULL DEFAULT 50,
    habitat      NVARCHAR(MAX) NULL,               -- capturado manualmente por el usuario
    notes        NVARCHAR(MAX) NULL,
    created_at   DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_pets_users FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE
);
GO

IF OBJECT_ID('dbo.feedings', 'U') IS NULL
CREATE TABLE dbo.feedings (
    id         INT IDENTITY(1,1) PRIMARY KEY,
    pet_id     INT          NOT NULL,
    amount_g   INT          NOT NULL,
    source     VARCHAR(10)  NOT NULL DEFAULT 'manual',
    created_at DATETIME2    NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_feedings_source CHECK (source IN ('auto', 'manual')),
    CONSTRAINT FK_feedings_pets FOREIGN KEY (pet_id) REFERENCES dbo.pets(id) ON DELETE CASCADE
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_feedings_pet_date')
CREATE INDEX IX_feedings_pet_date ON dbo.feedings (pet_id, created_at DESC);
GO
