using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace StockApi.Migrations
{
    /// <inheritdoc />
    public partial class AddPagosVentaSenasRecargo : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Estado",
                table: "Ventas",
                type: "nvarchar(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Pagada");

            migrationBuilder.AddColumn<decimal>(
                name: "Recargo",
                table: "Ventas",
                type: "decimal(18,2)",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "Saldo",
                table: "Ventas",
                type: "decimal(18,2)",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<bool>(
                name: "StockDescontado",
                table: "Ventas",
                type: "bit",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<decimal>(
                name: "RecargoDebito",
                table: "Configuracion",
                type: "decimal(5,2)",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.CreateTable(
                name: "VentaPagos",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    VentaId = table.Column<int>(type: "int", nullable: false),
                    Fecha = table.Column<DateTime>(type: "datetime2", nullable: false),
                    Medio = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    Monto = table.Column<decimal>(type: "decimal(18,2)", nullable: false),
                    RecargoPorcentaje = table.Column<decimal>(type: "decimal(5,2)", nullable: false),
                    Recargo = table.Column<decimal>(type: "decimal(18,2)", nullable: false),
                    Cuotas = table.Column<int>(type: "int", nullable: true),
                    CajaSesionId = table.Column<int>(type: "int", nullable: true),
                    Usuario = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VentaPagos", x => x.Id);
                    table.ForeignKey(
                        name: "FK_VentaPagos_Ventas_VentaId",
                        column: x => x.VentaId,
                        principalTable: "Ventas",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Ventas_Estado",
                table: "Ventas",
                column: "Estado");

            migrationBuilder.CreateIndex(
                name: "IX_VentaPagos_CajaSesionId",
                table: "VentaPagos",
                column: "CajaSesionId");

            migrationBuilder.CreateIndex(
                name: "IX_VentaPagos_Fecha",
                table: "VentaPagos",
                column: "Fecha");

            migrationBuilder.CreateIndex(
                name: "IX_VentaPagos_VentaId",
                table: "VentaPagos",
                column: "VentaId");

            // Ventas existentes: ya estaban cobradas por completo con un único medio de pago y
            // con el stock descontado. Se les crea su pago para que caja y reportes no cambien.
            migrationBuilder.Sql(@"
                UPDATE Ventas SET Estado = 'Pagada', Saldo = 0, Recargo = 0, StockDescontado = 1;

                INSERT INTO VentaPagos (VentaId, Fecha, Medio, Monto, RecargoPorcentaje, Recargo, Cuotas, CajaSesionId, Usuario)
                SELECT Id, Fecha, MedioPago, Total, 0, 0, NULL, CajaSesionId, Usuario
                FROM Ventas;");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "VentaPagos");

            migrationBuilder.DropIndex(
                name: "IX_Ventas_Estado",
                table: "Ventas");

            migrationBuilder.DropColumn(
                name: "Estado",
                table: "Ventas");

            migrationBuilder.DropColumn(
                name: "Recargo",
                table: "Ventas");

            migrationBuilder.DropColumn(
                name: "Saldo",
                table: "Ventas");

            migrationBuilder.DropColumn(
                name: "StockDescontado",
                table: "Ventas");

            migrationBuilder.DropColumn(
                name: "RecargoDebito",
                table: "Configuracion");
        }
    }
}
