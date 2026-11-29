using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InvernaderoInteligente.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class AgregarDiagnosticos : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Diagnosticos",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    InvernaderoId = table.Column<int>(type: "int", nullable: true),
                    FechaHora = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Especie = table.Column<string>(type: "nvarchar(60)", maxLength: 60, nullable: true),
                    ProbabilidadEspecie = table.Column<double>(type: "float", nullable: true),
                    Estado = table.Column<string>(type: "nvarchar(60)", maxLength: 60, nullable: true),
                    ProbabilidadEstado = table.Column<double>(type: "float", nullable: true),
                    HumedadSuelo = table.Column<double>(type: "float", nullable: true),
                    Nivel = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    Recomendacion = table.Column<string>(type: "nvarchar(300)", maxLength: 300, nullable: false),
                    Origen = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Diagnosticos", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Diagnosticos_FechaHora",
                table: "Diagnosticos",
                column: "FechaHora");

            migrationBuilder.CreateIndex(
                name: "IX_Diagnosticos_InvernaderoId",
                table: "Diagnosticos",
                column: "InvernaderoId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "Diagnosticos");
        }
    }
}
