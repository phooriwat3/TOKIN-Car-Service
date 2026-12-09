using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Tokin.CarService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class TrackTripDriverDispatch : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_FleetVehicles_Capacity",
                schema: "transport",
                table: "FleetVehicles");

            migrationBuilder.AddColumn<int>(
                name: "DriverRevision",
                schema: "transport",
                table: "TransportUnits",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "DriverRevision",
                schema: "transport",
                table: "DriverDispatchEvents",
                type: "int",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddCheckConstraint(
                name: "CK_FleetVehicles_Capacity",
                schema: "transport",
                table: "FleetVehicles",
                sql: "[Capacity] BETWEEN 1 AND 999");

            migrationBuilder.AddCheckConstraint(
                name: "CK_FleetVehicles_Type",
                schema: "transport",
                table: "FleetVehicles",
                sql: "[VehicleType] IN ('car', 'van', 'pickup', 'other')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_FleetVehicles_Capacity",
                schema: "transport",
                table: "FleetVehicles");

            migrationBuilder.DropCheckConstraint(
                name: "CK_FleetVehicles_Type",
                schema: "transport",
                table: "FleetVehicles");

            migrationBuilder.DropColumn(
                name: "DriverRevision",
                schema: "transport",
                table: "TransportUnits");

            migrationBuilder.DropColumn(
                name: "DriverRevision",
                schema: "transport",
                table: "DriverDispatchEvents");

            migrationBuilder.AddCheckConstraint(
                name: "CK_FleetVehicles_Capacity",
                schema: "transport",
                table: "FleetVehicles",
                sql: "[Capacity] > 0");
        }
    }
}
