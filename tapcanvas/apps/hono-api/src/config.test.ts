import { describe, expect, it } from "vitest";
import { DEFAULT_REGISTER_WELCOME_CREDITS, getConfig, parseRegisterWelcomeCredits } from "./config";
import type { WorkerEnv } from "./types";

function createEnv(overrides: Partial<WorkerEnv> = {}): WorkerEnv {
	return {
		DB: {} as WorkerEnv["DB"],
		JWT_SECRET: "jwt-secret",
		...overrides,
	};
}

describe("getConfig", () => {
	it("maps env values and channel switches", () => {
		const config = getConfig(
			createEnv({
				GITHUB_CLIENT_ID: "gh-id",
				GITHUB_CLIENT_SECRET: "gh-secret",
				LOGIN_URL: "https://example.com/login",
				RESEND_API_KEY: "rk",
				RESEND_FROM: "noreply@example.com",
				AUTH_EMAIL_DEV_ECHO: "1",
				AUTH_REGISTER_WELCOME_CREDITS: "88",
				SMTP_HOST: " smtp.qq.com ",
				SMTP_PORT: "465",
				SMTP_SECURE: "true",
				SMTP_USER: "user@qq.com",
				SMTP_PASS: "auth-code",
				SMTP_FROM: "user@qq.com",
			}),
		);

		expect(config.jwtSecret).toBe("jwt-secret");
		expect(config.githubClientId).toBe("gh-id");
		expect(config.githubClientSecret).toBe("gh-secret");
		expect(config.loginUrl).toBe("https://example.com/login");
		expect(config.resendApiKey).toBe("rk");
		expect(config.resendFrom).toBe("noreply@example.com");
		expect(config.authEmailDevEcho).toBe(true);
		expect(config.registerWelcomeCredits).toBe(88);
		expect(config.smtpHost).toBe("smtp.qq.com");
		expect(config.smtpPort).toBe(465);
		expect(config.smtpSecure).toBe(true);
		expect(config.smtpUser).toBe("user@qq.com");
		expect(config.smtpPass).toBe("auth-code");
		expect(config.smtpFrom).toBe("user@qq.com");
	});

	it("uses explicit defaults when env fields are missing", () => {
		const config = getConfig(createEnv({ JWT_SECRET: "" }));

		expect(config.jwtSecret).toBe("dev-secret");
		expect(config.githubClientId).toBeNull();
		expect(config.githubClientSecret).toBeNull();
		expect(config.loginUrl).toBeNull();
		expect(config.resendApiKey).toBeNull();
		expect(config.resendFrom).toBeNull();
		expect(config.authEmailDevEcho).toBe(false);
		expect(config.registerWelcomeCredits).toBe(DEFAULT_REGISTER_WELCOME_CREDITS);
		expect(config.smtpHost).toBeNull();
		expect(config.smtpPort).toBeNull();
		expect(config.smtpSecure).toBe(false);
		expect(config.smtpFrom).toBeNull();
	});

	it("keeps blank mail settings unset instead of treating them as configured", () => {
		const config = getConfig(createEnv({ SMTP_HOST: "  ", SMTP_FROM: "", RESEND_API_KEY: " " }));

		expect(config.smtpHost).toBeNull();
		expect(config.smtpFrom).toBeNull();
		expect(config.resendApiKey).toBeNull();
	});

	it("parses the welcome credit amount", () => {
		expect(parseRegisterWelcomeCredits(undefined)).toBe(50);
		expect(parseRegisterWelcomeCredits("0")).toBe(0);
		expect(parseRegisterWelcomeCredits("120.9")).toBe(120);
		expect(parseRegisterWelcomeCredits("-5")).toBe(0);
		expect(parseRegisterWelcomeCredits("abc")).toBe(0);
	});
});
