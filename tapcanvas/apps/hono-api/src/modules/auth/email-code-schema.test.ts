import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const appRoot = path.resolve(__dirname, "../../..");
const migrationSql = readFileSync(
	path.join(appRoot, "prisma/migrations/20261224100000_email_login_codes_purpose/migration.sql"),
	"utf8",
);
const bootstrapSql = readFileSync(path.join(appRoot, "schema.sql"), "utf8");
const prismaSchema = readFileSync(path.join(appRoot, "prisma/schema.prisma"), "utf8");

describe("email code purpose and attempt columns", () => {
	it("adds both columns idempotently without dropping anything", () => {
		expect(migrationSql).toContain('ADD COLUMN IF NOT EXISTS "purpose" TEXT NOT NULL DEFAULT \'login\'');
		expect(migrationSql).toContain('ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0');
		expect(migrationSql).not.toMatch(/DROP\s+(TABLE|COLUMN)/i);
	});

	it("keeps the runtime bootstrap, the migration and the Prisma contract aligned", () => {
		const table = bootstrapSql.slice(bootstrapSql.indexOf("CREATE TABLE IF NOT EXISTS email_login_codes"));
		expect(table).toContain("purpose TEXT NOT NULL DEFAULT 'login'");
		expect(table).toContain("attempts INTEGER NOT NULL DEFAULT 0");
		expect(table).toContain("ALTER TABLE email_login_codes ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'login';");
		expect(table).toContain("ALTER TABLE email_login_codes ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0;");

		const model = prismaSchema.slice(prismaSchema.indexOf("model email_login_codes"));
		expect(model).toContain('purpose    String  @default("login")');
		expect(model).toContain("attempts   Int     @default(0)");
	});
});
