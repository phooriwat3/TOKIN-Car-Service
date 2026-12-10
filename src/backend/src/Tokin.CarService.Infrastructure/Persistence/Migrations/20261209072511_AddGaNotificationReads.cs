using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Tokin.CarService.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class AddGaNotificationReads : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "GaNotificationReads",
                schema: "workflow",
                columns: table => new
                {
                    AdminId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    OutboxMessageId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ReadAtUtc = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false, defaultValueSql: "TODATETIMEOFFSET(SYSUTCDATETIME(), '+00:00')")
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_GaNotificationReads", x => new { x.AdminId, x.OutboxMessageId });
                    table.ForeignKey(
                        name: "FK_GaNotificationReads_OutboxMessages_OutboxMessageId",
                        column: x => x.OutboxMessageId,
                        principalSchema: "workflow",
                        principalTable: "OutboxMessages",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_GaNotificationReads_UserAccounts_AdminId",
                        column: x => x.AdminId,
                        principalSchema: "core",
                        principalTable: "UserAccounts",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_GaNotificationReads_OutboxMessageId",
                schema: "workflow",
                table: "GaNotificationReads",
                column: "OutboxMessageId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "GaNotificationReads",
                schema: "workflow");
        }
    }
}
