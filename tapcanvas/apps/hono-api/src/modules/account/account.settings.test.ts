import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppContext } from "../../types";

const { prisma } = vi.hoisted(() => ({
	prisma: {
		commerce_dictionaries: {
			findUnique: vi.fn(),
			upsert: vi.fn(),
		},
		users: { findUnique: vi.fn() },
	},
}));

vi.mock("../../platform/node/prisma", () => ({ getPrismaClient: () => prisma }));

import { readAccountSettings, resolveConfiguredPlatformOwnerId, saveAccountSettings } from "./account.settings";

function createContext(platformOwnerId?: string): AppContext {
	return {
		env: {
			DB: {},
			...(platformOwnerId ? { COMMERCE_PLATFORM_OWNER_ID: platformOwnerId } : {}),
		} as AppContext["env"],
		get: () => "admin-user",
	} as unknown as AppContext;
}

const settings = {
	checkInEnabled: true,
	checkInRewardCredits: 20,
	membershipEnabled: true,
	sessionTtlDays: 7,
	maxActiveSessions: 10,
};

describe("account settings ownership", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("falls back to the built-in administrator when no platform owner is configured", async () => {
		expect(resolveConfiguredPlatformOwnerId(createContext())).toBe("tapcanvas_admin");

		await expect(readAccountSettings(createContext())).resolves.toEqual({
			configured: false,
			settings: null,
			effectiveSessionTtlDays: 7,
			effectiveMaxActiveSessions: 10,
		});
		expect(prisma.commerce_dictionaries.findUnique).toHaveBeenCalledWith(expect.objectContaining({
			where: {
				owner_id_dict_type_code: {
					owner_id: "tapcanvas_admin",
					dict_type: "platform_account",
					code: "member_center",
				},
			},
		}));
	});

	it("reads only the configured platform owner's settings", async () => {
		prisma.commerce_dictionaries.findUnique.mockResolvedValue({ value_json: JSON.stringify(settings), enabled: 1 });

		const state = await readAccountSettings(createContext("platform-owner"));

		expect(state).toEqual({ configured: true, settings, effectiveSessionTtlDays: 7, effectiveMaxActiveSessions: 10 });
		expect(prisma.commerce_dictionaries.findUnique).toHaveBeenCalledWith(expect.objectContaining({
			where: {
				owner_id_dict_type_code: {
					owner_id: "platform-owner",
					dict_type: "platform_account",
					code: "member_center",
				},
			},
		}));
	});

	it("saves the settings under the fallback owner once the administrator exists", async () => {
		prisma.users.findUnique.mockResolvedValue({ id: "tapcanvas_admin" });
		prisma.commerce_dictionaries.upsert.mockResolvedValue({});
		prisma.commerce_dictionaries.findUnique.mockResolvedValue({ value_json: JSON.stringify(settings), enabled: 1 });

		await expect(saveAccountSettings(createContext(), settings)).resolves.toMatchObject({ configured: true, settings });

		expect(prisma.commerce_dictionaries.upsert).toHaveBeenCalledWith(expect.objectContaining({
			where: {
				owner_id_dict_type_code: {
					owner_id: "tapcanvas_admin",
					dict_type: "platform_account",
					code: "member_center",
				},
			},
			update: expect.objectContaining({ enabled: 1 }),
		}));
	});

	it("fails explicitly when the resolved platform owner does not exist", async () => {
		prisma.users.findUnique.mockResolvedValue(null);

		await expect(saveAccountSettings(createContext(), settings)).rejects.toMatchObject({
			status: 409,
			code: "account_platform_owner_missing",
		});
		expect(prisma.commerce_dictionaries.upsert).not.toHaveBeenCalled();
	});
});
