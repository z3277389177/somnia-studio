import { describe, expect, it } from "vitest";
import {
	formatPublicChatFailureMessage,
	maskPublicChatRequestId,
	normalizePublicChatTerminalTurnSummary,
} from "./public-chat-failure-message";

describe("public chat failure messages", () => {
	it("maps provider, pool and proxy errors to readable Chinese", () => {
		expect(formatPublicChatFailureMessage("deepseek_harness_provider_error")).toBe("模型服务暂时不可用，请稍后重试");
		expect(formatPublicChatFailureMessage('400: {"message":"No enabled accounts, import cookies first"}'))
			.toBe("模型号池暂无可用账号，请稍后重试");
		expect(formatPublicChatFailureMessage("All accounts are temporarily busy or cooling down, retry later"))
			.toBe("模型号池全部账号暂时繁忙或冷却中，请稍后重试");
		expect(formatPublicChatFailureMessage("proxy_err: HTTP CONNECT failed")).toBe("模型服务网络代理异常，请稍后重试");
	});

	it("replaces running placeholders and raw codes on failed turns with a masked request id", () => {
		const turnId = "public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2b413408fc027b507529a251e77d0952";
		expect(maskPublicChatRequestId(turnId)).toBe("public-chat-turn:14da1fd2…7d0952");
		expect(normalizePublicChatTerminalTurnSummary({
			summary: "小 T 正在执行当前回合",
			reasonCode: "deepseek_harness_provider_error",
			turnId,
			status: "failed",
		})).toBe("小 T 当前回合失败：模型服务暂时不可用，请稍后重试（请求 ID：public-chat-turn:14da1fd2…7d0952）");
		expect(normalizePublicChatTerminalTurnSummary({
			summary: '小 T 当前回合失败：400: {"message":"No enabled accounts, import cookies first"}',
			reasonCode: "deepseek_harness_provider_error",
			turnId,
			status: "failed",
		})).toBe("小 T 当前回合失败：模型号池暂无可用账号，请稍后重试（请求 ID：public-chat-turn:14da1fd2…7d0952）");
	});

	it("keeps successful summaries untouched", () => {
		expect(normalizePublicChatTerminalTurnSummary({
			summary: "小 T 已完成并验证当前回合交付",
			reasonCode: "delivery_verified",
			turnId: "public-chat-turn:abc",
			status: "succeeded",
		})).toBe("小 T 已完成并验证当前回合交付");
	});
});
