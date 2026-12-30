/** User-facing Chinese failure summaries for the Harness chat lifecycle. */

const ASCII_INTERNAL_CODE = /^[a-z][a-z0-9_]*$/;
const RAW_UPSTREAM_PAYLOAD = /^\d{3}\s*:|^\s*\{/;

export function maskRequestId(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  const colon = raw.lastIndexOf(":");
  const prefix = colon >= 0 ? raw.slice(0, colon + 1) : "";
  const tail = colon >= 0 ? raw.slice(colon + 1) : raw;
  if (tail.length <= 14) return raw;
  return `${prefix}${tail.slice(0, 8)}…${tail.slice(-6)}`;
}

export function formatHarnessFailureMessage(reasonOrMessage: unknown): string {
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

export function formatHarnessFailureSummary(input: {
  reasonCode?: unknown;
  message?: unknown;
  requestId?: unknown;
}): string {
  const friendly = formatHarnessFailureMessage(input.message || input.reasonCode);
  const masked = maskRequestId(input.requestId);
  return masked ? `${friendly}（请求 ID：${masked}）` : friendly;
}
