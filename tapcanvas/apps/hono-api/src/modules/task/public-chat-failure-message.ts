const ASCII_INTERNAL_CODE = /^[a-z][a-z0-9_]*$/;
const RAW_UPSTREAM_PAYLOAD = /^\d{3}\s*:|^\s*\{/;
const RUNNING_PLACEHOLDER_TEXT =
	/^(小 T 正在执行当前回合|正在处理你的请求|等待执行器受理…?|正在整理最终结果|正在校验并提交请求)$/;

export function maskPublicChatRequestId(value: unknown): string {
	const raw = typeof value === "string" ? value.trim() : "";
	if (!raw) return "";
	const colon = raw.lastIndexOf(":");
	const prefix = colon >= 0 ? raw.slice(0, colon + 1) : "";
	const tail = colon >= 0 ? raw.slice(colon + 1) : raw;
	if (tail.length <= 14) return raw;
	return `${prefix}${tail.slice(0, 8)}…${tail.slice(-6)}`;
}

function appendMaskedRequestId(text: string, requestId: unknown): string {
	const masked = maskPublicChatRequestId(requestId);
	if (!masked || text.includes("请求 ID：")) return text;
	return `${text}（请求 ID：${masked}）`;
}

export function formatPublicChatFailureMessage(reasonOrMessage: unknown): string {
	const raw = typeof reasonOrMessage === "string" ? reasonOrMessage.trim() : "";
	if (!raw) return "模型服务暂时不可用，请稍后重试";
	const lower = raw.toLowerCase();
	if (raw === "llm_provider_response_failed") {
		return "模型供应商未返回完整结果，具体原因已记录在执行日志中";
	}
	if (
		lower.includes("no enabled accounts") ||
		lower.includes("no available accounts") ||
		lower.includes("import cookies first")
	) {
		return "模型号池暂无可用账号，请稍后重试";
	}
	if (
		lower.includes("temporarily busy or cooling down") ||
		lower.includes("cooling down") ||
		lower.includes("all accounts are busy")
	) {
		return "模型号池全部账号暂时繁忙或冷却中，请稍后重试";
	}
	if (lower.includes("proxy") || lower.includes("http 407") || /\b407\b/.test(lower)) {
		return "模型服务网络代理异常，请稍后重试";
	}
	if (
		lower.includes("token quota") ||
		lower.includes("quota") ||
		lower.includes("rate limit") ||
		/\b429\b/.test(lower) ||
		/\b402\b/.test(lower)
	) {
		return "模型服务额度或频率受限，请稍后重试";
	}
	if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("deadline")) {
		return "模型服务响应超时，请稍后重试";
	}
	if (raw === "deepseek_harness_turn_incomplete") {
		return "模型服务未完成本轮回复，请稍后重试";
	}
	if (raw.startsWith("delivery_verification")) {
		return "本轮回复未通过交付校验，请稍后重试";
	}
	if (
		raw === "deepseek_harness_provider_error" ||
		raw === "deepseek_harness_turn_failed" ||
		raw === "deepseek_harness_bridge_failed" ||
		raw === "deepseek_harness_process_restarted" ||
		lower.includes("provider_error") ||
		lower.includes("provider error") ||
		lower.includes("upstream") ||
		lower.includes("econn") ||
		lower.includes("network") ||
		lower.includes("connect")
	) {
		return "模型服务暂时不可用，请稍后重试";
	}
	if (ASCII_INTERNAL_CODE.test(raw) || RAW_UPSTREAM_PAYLOAD.test(raw)) {
		return "模型服务暂时不可用，请稍后重试";
	}
	return raw;
}

/**
 * Normalize a terminal failed/cancelled turn summary so raw provider codes and
 * running placeholders never leak to the chat UI. Keeps a masked request ID.
 */
export function normalizePublicChatTerminalTurnSummary(input: {
	summary: unknown;
	reasonCode?: unknown;
	turnId?: unknown;
	status?: unknown;
}): string {
	const summary = typeof input.summary === "string" ? input.summary.trim() : "";
	const failurePrefix = "小 T 当前回合失败：";
	if (summary.startsWith(failurePrefix)) {
		return appendMaskedRequestId(
			`${failurePrefix}${formatPublicChatFailureMessage(summary.slice(failurePrefix.length))}`,
			input.turnId,
		);
	}
	const abnormalPrefix = "小 T 当前回合异常终止：";
	if (summary.startsWith(abnormalPrefix)) {
		return appendMaskedRequestId(
			`${abnormalPrefix}${formatPublicChatFailureMessage(summary.slice(abnormalPrefix.length))}`,
			input.turnId,
		);
	}
	const failedOrCancelled = input.status === "failed" || input.status === "cancelled";
	const placeholderOrEmpty = !summary || RUNNING_PLACEHOLDER_TEXT.test(summary);
	if (placeholderOrEmpty) {
		if (!failedOrCancelled) return summary;
		return appendMaskedRequestId(
			`${failurePrefix}${formatPublicChatFailureMessage(input.reasonCode)}`,
			input.turnId,
		);
	}
	if (ASCII_INTERNAL_CODE.test(summary) || RAW_UPSTREAM_PAYLOAD.test(summary) || summary.startsWith("{")) {
		return appendMaskedRequestId(
			`${failurePrefix}${formatPublicChatFailureMessage(summary)}`,
			input.turnId,
		);
	}
	return summary;
}
