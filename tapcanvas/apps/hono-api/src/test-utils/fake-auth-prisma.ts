// 认证相关单测用的内存版 Prisma 替身：只实现 auth 模块用到的那几类查询，状态在表之间真实流转。
import { vi } from "vitest";

type Row = Record<string, unknown>;

type Condition = Record<string, unknown>;

function matches(row: Row, where: Condition): boolean {
	return Object.entries(where).every(([key, value]) => {
		if (key === "OR") return (value as Condition[]).some((clause) => matches(row, clause));
		if (value && typeof value === "object") {
			const condition = value as Condition;
			if ("equals" in condition) {
				const cell = row[key];
				if (condition.mode === "insensitive") {
					return typeof cell === "string" && cell.toLowerCase() === String(condition.equals).toLowerCase();
				}
				return cell === condition.equals;
			}
			if ("gt" in condition) return String(row[key]) > String(condition.gt);
			if ("lt" in condition) return Number(row[key]) < Number(condition.lt);
			if ("in" in condition) return (condition.in as unknown[]).includes(row[key]);
			if ("not" in condition) return row[key] !== condition.not;
		}
		return row[key] === value;
	});
}

function project(row: Row, select?: Record<string, true>): Row {
	if (!select) return { ...row };
	return Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]));
}

function apply(row: Row, data: Row): void {
	for (const [key, value] of Object.entries(data)) {
		if (value && typeof value === "object" && "increment" in value) {
			row[key] = Number(row[key] ?? 0) + Number((value as { increment: number }).increment);
		} else {
			row[key] = value;
		}
	}
}

function sorted(rows: Row[], orderBy?: Record<string, "asc" | "desc">): Row[] {
	if (!orderBy) return rows;
	const [key, direction] = Object.entries(orderBy)[0];
	return [...rows].sort((a, b) => (String(a[key]) < String(b[key]) ? -1 : 1) * (direction === "desc" ? -1 : 1));
}

export function createFakeAuthPrisma() {
	const tables: Record<string, Row[]> = {
		users: [],
		teams: [],
		auth_sessions: [],
		email_login_codes: [],
	};
	// 与 Prisma schema 的列默认值保持一致，业务代码依赖数据库补齐这些字段。
	const defaults: Record<string, Row> = {
		email_login_codes: { purpose: "login", attempts: 0 },
		users: { guest: 0, disabled: 0 },
	};
	const prisma: Record<string, unknown> = {
		$executeRaw: vi.fn(),
		$transaction: async <T>(run: (tx: unknown) => Promise<T>): Promise<T> => run(prisma),
	};
	for (const [name, rows] of Object.entries(tables)) {
		prisma[name] = {
			findFirst: async (args: { where: Condition; orderBy?: Record<string, "asc" | "desc">; select?: Record<string, true> }) =>
				sorted(rows.filter((row) => matches(row, args.where)), args.orderBy).map((row) => project(row, args.select))[0] ?? null,
			findMany: async (args: { where: Condition; select?: Record<string, true>; take?: number }) =>
				rows.filter((row) => matches(row, args.where)).slice(0, args.take ?? rows.length).map((row) => project(row, args.select)),
			findUnique: async (args: { where: Condition; select?: Record<string, true> }) => {
				const row = rows.find((item) => matches(item, args.where));
				return row ? project(row, args.select) : null;
			},
			create: async (args: { data: Row; select?: Record<string, true> }) => {
				const row = { ...defaults[name], ...args.data };
				rows.push(row);
				return project(row, args.select);
			},
			update: async (args: { where: Condition; data: Row }) => {
				const row = rows.find((item) => matches(item, args.where));
				if (!row) throw new Error(`fake prisma: ${name} row not found`);
				apply(row, args.data);
				return { ...row };
			},
			updateMany: async (args: { where: Condition; data: Row }) => {
				const matched = rows.filter((item) => matches(item, args.where));
				matched.forEach((row) => apply(row, args.data));
				return { count: matched.length };
			},
		};
	}
	return { prisma, tables };
}

export async function sha256Hex(input: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
	return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
