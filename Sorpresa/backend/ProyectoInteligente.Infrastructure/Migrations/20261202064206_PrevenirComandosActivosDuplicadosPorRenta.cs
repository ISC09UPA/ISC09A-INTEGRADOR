using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ProyectoInteligente.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class PrevenirComandosActivosDuplicadosPorRenta : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql(
                """
                IF EXISTS (
                    SELECT 1
                    FROM [ComandosDispositivo]
                    WHERE [RentaId] IS NOT NULL
                      AND [Estado] IN (N'Pendiente', N'Enviado')
                    GROUP BY [RentaId]
                    HAVING COUNT(*) > 1
                )
                BEGIN
                    DECLARE @duplicados nvarchar(max);

                    SELECT @duplicados = STRING_AGG(
                        CAST(N'RentaId ' + CONVERT(nvarchar(20), d.[RentaId]) +
                             N' (comandos: ' + CONVERT(nvarchar(20), d.[Cantidad]) +
                             N', ids/commandIds: ' + d.[Comandos] + N')' AS nvarchar(max)),
                        N'; ')
                    FROM (
                        SELECT [RentaId],
                               COUNT(*) AS [Cantidad],
                               STRING_AGG(
                                   CAST(CONVERT(nvarchar(20), [Id]) + N'/' + [CommandId] AS nvarchar(max)),
                                   N', ') WITHIN GROUP (ORDER BY [Id]) AS [Comandos]
                        FROM [ComandosDispositivo]
                        WHERE [RentaId] IS NOT NULL
                          AND [Estado] IN (N'Pendiente', N'Enviado')
                        GROUP BY [RentaId]
                        HAVING COUNT(*) > 1
                    ) AS d;

                    DECLARE @mensaje nvarchar(2048) =
                        N'No se puede crear IX_ComandosDispositivo_RentaId_Activo: ' +
                        N'existen comandos activos duplicados por renta. ' +
                        LEFT(ISNULL(@duplicados, N''), 1900);
                    THROW 51000, @mensaje, 1;
                END
                """);

            migrationBuilder.DropIndex(
                name: "IX_ComandosDispositivo_RentaId",
                table: "ComandosDispositivo");

            migrationBuilder.CreateIndex(
                name: "IX_ComandosDispositivo_RentaId_Activo",
                table: "ComandosDispositivo",
                column: "RentaId",
                unique: true,
                filter: "[RentaId] IS NOT NULL AND [Estado] IN (N'Pendiente', N'Enviado')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_ComandosDispositivo_RentaId_Activo",
                table: "ComandosDispositivo");

            migrationBuilder.CreateIndex(
                name: "IX_ComandosDispositivo_RentaId",
                table: "ComandosDispositivo",
                column: "RentaId");
        }
    }
}
