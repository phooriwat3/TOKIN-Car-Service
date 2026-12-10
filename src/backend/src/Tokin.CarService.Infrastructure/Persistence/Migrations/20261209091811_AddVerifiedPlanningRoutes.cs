using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Tokin.CarService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddVerifiedPlanningRoutes : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "VerifiedPlanningRoutes",
                schema: "transport",
                columns: table => new
                {
                    RouteKey = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: false),
                    Pickup = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    DestinationA = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    DestinationB = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    Active = table.Column<bool>(type: "bit", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_VerifiedPlanningRoutes", x => x.RouteKey);
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "VerifiedPlanningRoutes",
                schema: "transport");
        }
    }
}
