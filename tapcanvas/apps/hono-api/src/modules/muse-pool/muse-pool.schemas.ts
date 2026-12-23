import { z } from "zod";

const proxy = z.object({
	server: z.string().trim().min(1),
	username: z.string().optional(),
	password: z.string().nullish(),
}).strict();

const cookieFields = {
	cookies: z.record(z.string()).optional(),
	cookie_header: z.string().nullish(),
	expires: z.record(z.number().int().safe()).optional(),
};
type CookieInput = { cookies?: Record<string, string>; cookie_header?: string | null };

function hasCookieInput(data: CookieInput): boolean {
	return Boolean(data.cookie_header?.trim() || Object.keys(data.cookies ?? {}).length);
}

export const importAccounts = z.object({
	...cookieFields,
	label: z.string().optional(),
	batch: z.string().nullish(),
	proxy: proxy.nullish(),
}).strict().refine((data) => hasCookieInput(data) || Boolean(data.batch?.trim()));

export const updateCookies = z.object(cookieFields).strict().refine(hasCookieInput);

export const patchAccount = z.object({
	label: z.string().optional(),
	enabled: z.boolean().optional(),
	proxy: proxy.nullable().optional(),
}).strict().refine((data) => Object.keys(data).length > 0);

export const proxyTest = z.object({ proxy }).strict().nullish();
export const queueSettings = z.object({
	queue_timeout: z.number().int().min(0).max(86400).optional(),
}).strict();
export const clearTasks = z.object({ keep: z.number().int().safe().nonnegative().optional() })
	.strict().optional();

export const taskLimit = z.string().regex(/^\d+$/).pipe(
	z.coerce.number().int().min(1).max(500),
).optional();
export const keepaliveForce = z.enum(["true", "false"]).optional();
export const entityId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
