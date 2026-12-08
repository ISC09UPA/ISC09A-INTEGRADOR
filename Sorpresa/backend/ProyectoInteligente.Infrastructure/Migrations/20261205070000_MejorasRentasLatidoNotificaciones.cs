using LockerSmart.Infrastructure.Data;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable
namespace LockerSmart.Infrastructure.Migrations;

/// <summary>
/// Tarifa y avisos de rentas, resolución por administrador, latido de lockers,
/// notificaciones push y recuperación de contraseña. Solo agrega columnas (sin pérdida de datos).
/// </summary>
[DbContext(typeof(AppDbContext))]
[Migration("20261205070000_MejorasRentasLatidoNotificaciones")]
public partial class MejorasRentasLatidoNotificaciones : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.AddColumn<decimal>(
            name: "Costo", table: "Rentas", type: "decimal(10,2)", precision: 10, scale: 2,
            nullable: false, defaultValue: 0m);
        migrationBuilder.AddColumn<bool>(
            name: "AvisoVencimientoEnviado", table: "Rentas", type: "bit", nullable: false, defaultValue: false);
        migrationBuilder.AddColumn<string>(
            name: "NotaAdministrador", table: "Rentas", type: "nvarchar(500)", maxLength: 500, nullable: true);

        migrationBuilder.AddColumn<DateTime>(
            name: "UltimoLatidoUtc", table: "Lockers", type: "datetime2", nullable: true);

        migrationBuilder.AddColumn<string>(
            name: "PushToken", table: "Usuarios", type: "nvarchar(200)", maxLength: 200, nullable: true);
        migrationBuilder.AddColumn<string>(
            name: "ResetCodigoHash", table: "Usuarios", type: "nvarchar(100)", maxLength: 100, nullable: true);
        migrationBuilder.AddColumn<DateTime>(
            name: "ResetExpiraUtc", table: "Usuarios", type: "datetime2", nullable: true);
        migrationBuilder.AddColumn<int>(
            name: "ResetIntentos", table: "Usuarios", type: "int", nullable: false, defaultValue: 0);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "Costo", table: "Rentas");
        migrationBuilder.DropColumn(name: "AvisoVencimientoEnviado", table: "Rentas");
        migrationBuilder.DropColumn(name: "NotaAdministrador", table: "Rentas");
        migrationBuilder.DropColumn(name: "UltimoLatidoUtc", table: "Lockers");
        migrationBuilder.DropColumn(name: "PushToken", table: "Usuarios");
        migrationBuilder.DropColumn(name: "ResetCodigoHash", table: "Usuarios");
        migrationBuilder.DropColumn(name: "ResetExpiraUtc", table: "Usuarios");
        migrationBuilder.DropColumn(name: "ResetIntentos", table: "Usuarios");
    }
}
