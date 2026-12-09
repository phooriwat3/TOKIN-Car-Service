using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Tokin.CarService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddGaTransportPlanning : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "PlanningRunId",
                schema: "transport",
                table: "TransportUnits",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "PlanningDays",
                schema: "transport",
                columns: table => new
                {
                    ServiceDate = table.Column<DateOnly>(type: "date", nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false),
                    RunsJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    UpdatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    UpdatedAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanningDays", x => x.ServiceDate);
                    table.CheckConstraint("CK_PlanningDays_RunsJson", "ISJSON([RunsJson]) = 1");
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PlanningDays",
                schema: "transport");

            migrationBuilder.DropColumn(
                name: "PlanningRunId",
                schema: "transport",
                table: "TransportUnits");
        }
    }
}
