import type { PrismaClient } from "../types";
import { getRequestTraceContext, recordTraceEvent } from "../trace-context";
import { redactTraceText, summarizeErrorForTrace } from "../trace";

export type SqlClient = Pick<PrismaClient, "$queryRawUnsafe" | "$executeRawUnsafe">;

const MAX_SQL_TEMPLATE_CHARS = 800;

// 只落脱敏 SQL 模板：折叠空白、字符串字面量替换为 '?'，绝不记录绑定参数。
export function redactSqlTemplate(sql: string): string {
	const compact = String(sql || "").replace(/\s+/g, " ").trim();
	const template = compact.replace(/'(?:[^']|'')*'/g, "'?'");
	return template.length > MAX_SQL_TEMPLATE_CHARS
		? `${template.slice(0, MAX_SQL_TEMPLATE_CHARS)}…(truncated,len=${template.length})`
		: template;
}

function summarizeDbError(error: unknown): string {
	const summary = summarizeErrorForTrace(error);
	if (!summary) return "db_error";
	const code =
		error && typeof error === "object" && "code" in error && typeof (error as { code?: unknown }).code === "string"
			? (error as { code: string }).code.slice(0, 64)
			: "";
	return redactTraceText(code && !summary.includes(code) ? `${code}: ${summary}` : summary, 300);
}

async function tracedDbCall<T>(pgSql: string, run: () => Promise<T>): Promise<T> {
	const ctx = getRequestTraceContext();
	if (!ctx) return run();
	const startedAt = Date.now();
	try {
		const result = await run();
		const durationMs = Math.max(0, Date.now() - startedAt);
		if (durationMs >= ctx.dbSlowThresholdMs) {
			recordTraceEvent("db:slow", {
				sql: redactSqlTemplate(pgSql),
				durationMs,
				thresholdMs: ctx.dbSlowThresholdMs,
			});
		}
		return result;
	} catch (error: unknown) {
		recordTraceEvent("db:error", {
			sql: redactSqlTemplate(pgSql),
			durationMs: Math.max(0, Date.now() - startedAt),
			error: summarizeDbError(error),
		});
		throw error;
	}
}

function tracedQueryRaw<T>(db: SqlClient, pgSql: string, params: unknown[]): Promise<T> {
	return tracedDbCall(pgSql, () => db.$queryRawUnsafe<T>(pgSql, ...params));
}

export type DbClient = {
	db: PrismaClient;
};

type TableInfoRow = {
	cid: number;
	name: string;
	type: string;
	notnull: number;
	dflt_value: string | null;
	pk: number;
};

function replaceSqliteJsonExtract(sql: string): string {
	return sql.replace(
		/json_extract\(\s*([a-zA-Z0-9_.]+)\s*,\s*'\$\.([a-zA-Z0-9_]+)'\s*\)/g,
		"($1::jsonb ->> '$2')",
	);
}

function replaceSqliteDatetime(sql: string): string {
	const withNow = sql
		.replace(
			/datetime\(\s*'now'\s*,\s*'(-?\d+)\s+day'\s*\)/g,
			"(NOW() + INTERVAL '1 day' * ($1))",
		)
		.replace(
			/datetime\(\s*'now'\s*,\s*'(-?\d+)\s+minutes?'\s*\)/g,
			"(NOW() + INTERVAL '1 minute' * ($1))",
		)
		.replace(
			/datetime\(\s*'now'\s*,\s*'(-?\d+)\s+hour'\s*\)/g,
			"(NOW() + INTERVAL '1 hour' * ($1))",
		);
	return withNow.replace(/datetime\(\s*([a-zA-Z0-9_.]+)\s*\)/g, "($1::timestamptz)");
}

function replaceSqliteInsertOrIgnore(sql: string): string {
	if (!/^\s*INSERT\s+OR\s+IGNORE\s+INTO\s+/i.test(sql)) return sql;
	const replaced = sql.replace(/^\s*INSERT\s+OR\s+IGNORE\s+INTO\s+/i, "INSERT INTO ");
	if (/\bON\s+CONFLICT\b/i.test(replaced)) return replaced;
	return `${replaced} ON CONFLICT DO NOTHING`;
}

function replaceSqliteIfNull(sql: string): string {
	return sql.replace(/\bIFNULL\s*\(/gi, "COALESCE(");
}

function replaceTextTimestampComparisons(sql: string): string {
	return sql.replace(
		/\b([a-zA-Z_][a-zA-Z0-9_.]*)\b\s*(>=|>|<=|<)\s*\(\s*NOW\(\)\s*\+\s*INTERVAL/g,
		"($1::timestamptz) $2 (NOW() + INTERVAL",
	);
}

function replacePlaceholders(sql: string): string {
	let index = 0;
	let out = "";
	let inSingle = false;
	let inDouble = false;
	for (let i = 0; i < sql.length; i += 1) {
		const ch = sql[i];
		if (ch === "'" && !inDouble) {
			const next = sql[i + 1];
			if (inSingle && next === "'") {
				out += "''";
				i += 1;
				continue;
			}
			inSingle = !inSingle;
			out += ch;
			continue;
		}
		if (ch === `"` && !inSingle) {
			inDouble = !inDouble;
			out += ch;
			continue;
		}
		if (ch === "?" && !inSingle && !inDouble) {
			index += 1;
			out += `$${index}`;
			continue;
		}
		out += ch;
	}
	return out;
}

function toPgSql(rawSql: string): string {
	let sql = String(rawSql || "").trim();
	sql = replaceSqliteJsonExtract(sql);
	sql = replaceSqliteDatetime(sql);
	sql = replaceSqliteInsertOrIgnore(sql);
	sql = replaceSqliteIfNull(sql);
	sql = replaceTextTimestampComparisons(sql);
	sql = replacePlaceholders(sql);
	return sql;
}

function normalizeBigIntValue(value: unknown): unknown {
	if (typeof value === "bigint") return Number(value);
	if (value instanceof Date) return value.toISOString();
	if (Buffer.isBuffer(value)) return value;
	if (Array.isArray(value)) return value.map((item) => normalizeBigIntValue(item));
	if (value && typeof value === "object") {
		if ("toNumber" in value && typeof value.toNumber === "function") {
			const numeric = value.toNumber();
			if (Number.isFinite(numeric)) return numeric;
		}
		const out: Record<string, unknown> = {};
		for (const [key, v] of Object.entries(value)) {
			out[key] = normalizeBigIntValue(v);
		}
		return out;
	}
	return value;
}

function isTableExistsSql(sql: string): boolean {
	return /select\s+name\s+from\s+sqlite_master\s+where\s+type='table'\s+and\s+name=/i.test(sql);
}

function isPragmaTableInfoSql(sql: string): boolean {
	return /^PRAGMA\s+table_info\(/i.test(sql.trim());
}

function parsePragmaTableName(sql: string): string {
	const m = sql.trim().match(/^PRAGMA\s+table_info\(([^)]+)\)/i);
	if (!m) throw new Error(`Invalid PRAGMA table_info SQL: ${sql}`);
	return m[1].trim().replace(/^['"]|['"]$/g, "");
}

export async function queryAll<T = unknown>(
	db: SqlClient,
	sql: string,
	bindings: unknown[] = [],
): Promise<T[]> {
	if (isTableExistsSql(sql)) {
		const table = String(bindings[0] ?? "");
		const rows = await tracedQueryRaw<Array<{ name: string }>>(
			db,
			`SELECT table_name AS name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = $1`,
			[table],
		);
		return (rows as T[]) ?? [];
	}
	if (isPragmaTableInfoSql(sql)) {
		const table = parsePragmaTableName(sql);
		const rows = await tracedQueryRaw<TableInfoRow[]>(
			db,
			`SELECT
         ordinal_position - 1 AS cid,
         column_name AS name,
         data_type AS type,
         CASE WHEN is_nullable = 'NO' THEN 1 ELSE 0 END AS notnull,
         column_default AS dflt_value,
         CASE WHEN ordinal_position = 1 THEN 1 ELSE 0 END AS pk
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = $1
       ORDER BY ordinal_position ASC`,
			[table],
		);
		return (rows as T[]) ?? [];
	}
	const rows = await tracedQueryRaw<unknown[]>(db, toPgSql(sql), bindings);
	if (!Array.isArray(rows)) return [];
	return rows.map((row) => normalizeBigIntValue(row) as T);
}

export async function queryOne<T = unknown>(
	db: SqlClient,
	sql: string,
	bindings: unknown[] = [],
): Promise<T | null> {
	const rows = await queryAll<T>(db, sql, bindings);
	return rows.length > 0 ? rows[0] : null;
}

export async function execute(
	db: SqlClient,
	sql: string,
	bindings: unknown[] = [],
): Promise<void> {
	const pgSql = toPgSql(sql);
	await tracedDbCall(pgSql, () => db.$executeRawUnsafe(pgSql, ...bindings));
}

export async function executeWithChanges(
	db: SqlClient,
	sql: string,
	bindings: unknown[] = [],
): Promise<number> {
	const pgSql = toPgSql(sql);
	const changes = await tracedDbCall(pgSql, () => db.$executeRawUnsafe(pgSql, ...bindings));
	return Number(changes || 0);
}
