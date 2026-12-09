using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Tokin.CarService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddGaFleet : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "VehicleId",
                schema: "transport",
                table: "TransportUnits",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "FleetProviders",
                schema: "transport",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CompanyName = table.Column<string>(type: "nvarchar(160)", maxLength: 160, nullable: false),
                    ContactNumber = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: true),
                    Active = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    UpdatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_FleetProviders", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "FleetVehicles",
                schema: "transport",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    LicensePlate = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    NormalizedPlate = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    VehicleType = table.Column<string>(type: "nvarchar(80)", maxLength: 80, nullable: false),
                    Capacity = table.Column<int>(type: "int", nullable: false),
                    Ownership = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    ProviderId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    ContactNumber = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: true),
                    Active = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    UpdatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_FleetVehicles", x => x.Id);
                    table.CheckConstraint("CK_FleetVehicles_Capacity", "[Capacity] > 0");
                    table.CheckConstraint("CK_FleetVehicles_Ownership", "[Ownership] IN ('company', 'regular_hire', 'temporary')");
                    table.ForeignKey(
                        name: "FK_FleetVehicles_FleetProviders_ProviderId",
                        column: x => x.ProviderId,
                        principalSchema: "transport",
                        principalTable: "FleetProviders",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_TransportUnits_VehicleId",
                schema: "transport",
                table: "TransportUnits",
                column: "VehicleId");

            migrationBuilder.CreateIndex(
                name: "IX_FleetProviders_CompanyName",
                schema: "transport",
                table: "FleetProviders",
                column: "CompanyName",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_FleetVehicles_NormalizedPlate",
                schema: "transport",
                table: "FleetVehicles",
                column: "NormalizedPlate",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_FleetVehicles_ProviderId",
                schema: "transport",
                table: "FleetVehicles",
                column: "ProviderId");

            migrationBuilder.AddForeignKey(
                name: "FK_TransportUnits_FleetVehicles_VehicleId",
                schema: "transport",
                table: "TransportUnits",
                column: "VehicleId",
                principalSchema: "transport",
                principalTable: "FleetVehicles",
                principalColumn: "Id",
                onDelete: ReferentialAction.Restrict);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_TransportUnits_FleetVehicles_VehicleId",
                schema: "transport",
                table: "TransportUnits");

            migrationBuilder.DropTable(
                name: "FleetVehicles",
                schema: "transport");

            migrationBuilder.DropTable(
                name: "FleetProviders",
                schema: "transport");

            migrationBuilder.DropIndex(
                name: "IX_TransportUnits_VehicleId",
                schema: "transport",
                table: "TransportUnits");

            migrationBuilder.DropColumn(
                name: "VehicleId",
                schema: "transport",
                table: "TransportUnits");
        }
    }
}
