using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace LockerSmart.Infrastructure.Migrations;

/// <summary>
/// Guarda la Idempotency-Key de cada renta (única por usuario) para que un reenvío desde el
/// modo sin conexión no duplique la renta aunque el backend se reinicie o tenga varias instancias.
/// </summary>
[DbContext(typeof(AppDbContext))]
[Migration("20261205170000_IdempotenciaRentas")]
public partial class IdempotenciaRentas : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<string>(
            name: "ClaveIdempotencia", table: "Rentas", type: "nvarchar(100)", maxLength: 100, nullable: true);

        migrationBuilder.CreateIndex(
            name: "IX_Rentas_UsuarioId_ClaveIdempotencia",
            table: "Rentas",
            columns: new[] { "UsuarioId", "ClaveIdempotencia" },
            unique: true,
            filter: "[ClaveIdempotencia] IS NOT NULL");
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropIndex(name: "IX_Rentas_UsuarioId_ClaveIdempotencia", table: "Rentas");
        migrationBuilder.DropColumn(name: "ClaveIdempotencia", table: "Rentas");
    }
}
