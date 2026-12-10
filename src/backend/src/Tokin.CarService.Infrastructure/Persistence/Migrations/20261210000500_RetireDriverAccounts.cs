using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;

namespace Tokin.CarService.Infrastructure.Persistence.Migrations;

[DbContext(typeof(CarServiceDbContext))]
[Migration("20261210000500_RetireDriverAccounts")]
public sealed class RetireDriverAccounts : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) =>
        migrationBuilder.Sql("UPDATE [core].[UserAccounts] SET [Role] = 'Unknown', [IsActive] = 0 WHERE [Role] = 'Driver';");

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        // Retired accounts remain inactive during a schema rollback.
    }
}
