using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace StockApi.Migrations
{
    /// <inheritdoc />
    public partial class AddMedioPagoMovimientosCaja : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "MedioPago",
                table: "MovimientosCaja",
                type: "nvarchar(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "Efectivo");

            migrationBuilder.AddColumn<decimal>(
                name: "MontoEfectivo",
                table: "MovimientosCaja",
                type: "decimal(18,2)",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<decimal>(
                name: "MontoTransferencia",
                table: "MovimientosCaja",
                type: "decimal(18,2)",
                nullable: false,
                defaultValue: 0m);

            // Los movimientos anteriores se registraban como efectivo: todo su monto fue efectivo
            migrationBuilder.Sql("UPDATE MovimientosCaja SET MedioPago = 'Efectivo', MontoEfectivo = Monto, MontoTransferencia = 0");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "MedioPago",
                table: "MovimientosCaja");

            migrationBuilder.DropColumn(
                name: "MontoEfectivo",
                table: "MovimientosCaja");

            migrationBuilder.DropColumn(
                name: "MontoTransferencia",
                table: "MovimientosCaja");
        }
    }
}
