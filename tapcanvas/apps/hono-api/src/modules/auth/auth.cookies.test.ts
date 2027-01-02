import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import type { AppEnv, WorkerEnv } from "../../types";
import {
	attachAuthCookies,
	clearAuthCookies,
	resolveCookieOptions,
} from "./auth.cookies";

describe("browser auth cookies", () => {
	it("keeps the production session host-only, secure, HttpOnly, and SameSite=Lax", () => {
		expect(resolveCookieOptions("api.tapcanvas.com")).toEqual({
			path: "/",
			sameSite: "Lax",
			secure: true,
			httpOnly: true,
			maxAge: 604800,
		});
		expect(resolveCookieOptions("localhost.attacker.example").secure).toBe(true);
	});

	it("always sets Secure in production even when Host claims to be localhost", () => {
		expect(resolveCookieOptions("localhost", 3600, { nodeEnv: "production" }).secure).toBe(true);
		expect(resolveCookieOptions("127.0.0.1:5175", 3600, { nodeEnv: "production" }).secure).toBe(true);
	});

	it("does not downgrade Secure for HTTPS or for a non-local forwarded host", () => {
		expect(resolveCookieOptions("localhost:5175", 3600, {
			forwardedProto: "https",
			forwardedHost: "localhost:5175",
			nodeEnv: "development",
		}).secure).toBe(true);
		expect(resolveCookieOptions("localhost:5175", 3600, {
			requestUrl: "https://localhost:5175/",
			nodeEnv: "development",
		}).secure).toBe(true);
		expect(resolveCookieOptions("localhost", 3600, {
			forwardedHost: "evil.example",
			forwardedProto: "http",
			nodeEnv: "development",
		}).secure).toBe(true);
	});

	it("allows non-Secure cookies only for plain-http local development", () => {
		expect(resolveCookieOptions("localhost:5175", 3600, {
			forwardedProto: "http",
			nodeEnv: "development",
		}).secure).toBe(false);
	});

	it("only exposes a non-secret presence marker to browser JavaScript", async () => {
		const app = new Hono<AppEnv>();
		app.get("/", (c) => {
			attachAuthCookies(c, {
				accessToken: "secret-access-jwt",
				refreshToken: "secret-refresh-jwt",
				accessTokenExpiresInSeconds: 1800,
				refreshTokenExpiresInSeconds: 604800,
			});
			return c.text("ok");
		});
		const response = await app.request("https://api.tapcanvas.com/", {}, {} as WorkerEnv);
		const cookies = response.headers.getSetCookie();
		expect(cookies.some((value) => value.includes("tap_token=secret-access-jwt") && value.includes("HttpOnly") && value.includes("Max-Age=1800"))).toBe(true);
		expect(cookies.some((value) => value.includes("tap_refresh_token=secret-refresh-jwt") && value.includes("HttpOnly") && value.includes("Max-Age=604800"))).toBe(true);
		expect(cookies.some((value) => value.includes("tap_session_present=1") && !value.includes("HttpOnly"))).toBe(true);
	});

	it("clears access, refresh, and readable marker cookies together", async () => {
		const app = new Hono<AppEnv>();
		app.get("/", (c) => {
			clearAuthCookies(c);
			return c.text("ok");
		});
		const response = await app.request("https://api.tapcanvas.com/", {}, {} as WorkerEnv);
		const cookies = response.headers.getSetCookie();
		for (const name of ["tap_token", "tap_refresh_token", "tap_session_present"]) {
			expect(
				cookies.some(
					(value) => value.includes(`${name}=`) && value.includes("Max-Age=0"),
				),
			).toBe(true);
		}
	});
});
