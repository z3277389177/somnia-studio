import assert from "node:assert/strict";
import test from "node:test";

import { BridgeRequestError } from "./contracts.js";
import { buildHarnessExecutionSessionId, HarnessRuntime, harnessSystemPrompt } from "./harness-runtime.js";
import { RequestMcpGateway } from "./mcp-gateway.js";

const request = {
  sessionId: "public-session-1",
  userId: "user-1",
};

test("sends only the Somnia 小 T identity to the model and never the SDK name", () => {
  const prompt = harnessSystemPrompt("Hono 提供的本轮事实。");

  assert.ok(prompt.startsWith("Hono 提供的本轮事实。\n\n"));
  assert.match(prompt, /You are 小 T, the creative AI assistant of Somnia Studio\./);
  // 官方 profile 自带的身份开场白由 patch 关闭；这里保证 Bridge 自己注入的段落也不再提到 SDK。
  assert.doesNotMatch(prompt, /deepseek|harness/i);
  assert.match(prompt, /<tapcanvas_delivery_protocol>[\s\S]*<\/tapcanvas_delivery_protocol>/);
  assert.match(prompt, /state_change contract without media output/u);
  assert.match(prompt, /Never run shell commands, search or read local files/u);
});

test("rejects invalid explicit SDK handshake timeouts before initializing runtime resources", () => {
  for (const configured of ["", "abc", "0", "-1", "1.5", "Infinity", "9007199254740992"]) {
    assert.throws(
      () => new HarnessRuntime({
        workspaceRoot: process.cwd(),
        bridgeOrigin: "http://127.0.0.1:1",
        mcpGateway: new RequestMcpGateway(),
        environment: { AGENTS_INITIALIZE_TIMEOUT_MS: configured },
      }),
      (error: unknown) => error instanceof BridgeRequestError
        && error.code === "deepseek_harness_initialize_timeout_invalid",
    );
  }
});

test("mints a distinct DeepSeek Harness session for every physical execution", () => {
  const first = buildHarnessExecutionSessionId(request, "execution-1");
  const second = buildHarnessExecutionSessionId(request, "execution-2");

  assert.notEqual(first, second);
});

test("derives the same opaque session id from the same physical execution facts", () => {
  const first = buildHarnessExecutionSessionId(request, "execution-1");
  const second = buildHarnessExecutionSessionId(request, "execution-1");

  assert.equal(first, second);
  assert.match(first, /^tapcanvas-[a-f0-9]{64}$/);
  assert.equal(first.includes(request.sessionId), false);
  assert.equal(first.includes(request.userId), false);
});

test("allows enough handshake time for concurrent multi-task runtimes by default", () => {
  const runtime = new HarnessRuntime({
    workspaceRoot: process.cwd(),
    bridgeOrigin: "http://127.0.0.1:1",
    mcpGateway: new RequestMcpGateway(),
    environment: {},
  });
  // 默认握手时限必须高于 SDK 的 10s，否则并发拉起多个 dsh 子进程时会整轮失败。
  assert.equal((runtime as unknown as { initializeTimeoutMs: number }).initializeTimeoutMs, 60_000);
});

test("keeps ephemeral physical execution sessions unique without external identity", () => {
  const first = buildHarnessExecutionSessionId({}, "execution-1");
  const second = buildHarnessExecutionSessionId({}, "execution-2");

  assert.notEqual(first, second);
  assert.match(first, /^tapcanvas-[a-f0-9]{64}$/);
});
