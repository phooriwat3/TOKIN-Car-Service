using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Tokin.CarService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddPlanningOrders : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<Guid>(
                name: "AccountId",
                schema: "transport",
                table: "RequestPassengers",
                type: "uniqueidentifier",
                nullable: true);

            // Only the original, GA-created employee selection provides a verified identity for older named seats.
            migrationBuilder.Sql("""
                UPDATE passenger
                SET AccountId = account.Id
                FROM transport.RequestPassengers passenger
                JOIN transport.RequestRevisions creation ON creation.TransportRequestId = passenger.TransportRequestId
                  AND creation.RevisionNumber = 1 AND creation.ChangeSource = 'ga_assisted_booking'
                CROSS APPLY OPENJSON(creation.SnapshotJson, '$.employees') employee
                JOIN core.UserAccounts account ON account.Id = TRY_CONVERT(uniqueidentifier, JSON_VALUE(employee.value, '$.Id'))
                WHERE TRY_CONVERT(int, employee.[key]) = passenger.Sequence
                  AND NOT EXISTS (SELECT 1 FROM transport.RequestRevisions edit
                      WHERE edit.TransportRequestId = passenger.TransportRequestId AND edit.ChangeSource = 'requester_resubmission');
                """);

            migrationBuilder.CreateTable(
                name: "PlanningOrders",
                schema: "transport",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ServiceDate = table.Column<DateOnly>(type: "date", nullable: false),
                    Version = table.Column<int>(type: "int", nullable: false),
                    SelectionHash = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: false),
                    Kind = table.Column<string>(type: "nvarchar(12)", maxLength: 12, nullable: false),
                    Recipient = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    RecipientAccountId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    RecipientInboxHash = table.Column<string>(type: "varchar(64)", unicode: false, maxLength: 64, nullable: true),
                    ProviderId = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    PassengerKey = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    RunIdsJson = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    Body = table.Column<string>(type: "nvarchar(max)", nullable: false),
                    CreatedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    HandedOffBy = table.Column<Guid>(type: "uniqueidentifier", nullable: true),
                    HandedOffAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true),
                    OutboxId = table.Column<Guid>(type: "uniqueidentifier", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlanningOrders", x => x.Id);
                    table.ForeignKey(
                        name: "FK_PlanningOrders_OutboxMessages_OutboxId",
                        column: x => x.OutboxId,
                        principalSchema: "workflow",
                        principalTable: "OutboxMessages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Restrict);
                });

            migrationBuilder.CreateIndex(
                name: "IX_RequestPassengers_AccountId",
                schema: "transport",
                table: "RequestPassengers",
                column: "AccountId");

            migrationBuilder.CreateIndex(
                name: "IX_PlanningOrders_OutboxId",
                schema: "transport",
                table: "PlanningOrders",
                column: "OutboxId");

            migrationBuilder.CreateIndex(
                name: "IX_PlanningOrders_ServiceDate_Version_SelectionHash",
                schema: "transport",
                table: "PlanningOrders",
                columns: new[] { "ServiceDate", "Version", "SelectionHash" },
                unique: true);

            migrationBuilder.AddForeignKey(
                name: "FK_RequestPassengers_UserAccounts_AccountId",
                schema: "transport",
                table: "RequestPassengers",
                column: "AccountId",
                principalSchema: "core",
                principalTable: "UserAccounts",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_RequestPassengers_UserAccounts_AccountId",
                schema: "transport",
                table: "RequestPassengers");

            migrationBuilder.DropTable(
                name: "PlanningOrders",
                schema: "transport");

            migrationBuilder.DropIndex(
                name: "IX_RequestPassengers_AccountId",
                schema: "transport",
                table: "RequestPassengers");

            migrationBuilder.DropColumn(
                name: "AccountId",
                schema: "transport",
                table: "RequestPassengers");
        }
    }
}
