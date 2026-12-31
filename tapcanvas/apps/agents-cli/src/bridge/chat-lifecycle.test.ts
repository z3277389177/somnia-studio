import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import type { AgentsChatRequest } from "./contracts.js";
import { HarnessChatLifecycleStore } from "./chat-lifecycle.js";

function request(): AgentsChatRequest {
  return {
    prompt: "你是谁？",
    stream: true,
    systemPrompt: "You are 小T.",
    sessionId: "project:1:flow:1:lane:general",
    userId: "user-1",
    model: "gpt-5.6-luna",
    apiBaseUrl: "http://models.test/v1",
    apiKey: "test-key",
    apiStyle: "openai-responses",
    requiredSkills: [],
    requiredSkillCalls: [],
    externalSkills: [],
    externalSkillResolverConfig: null,
    referenceImages: [],
    assetInputs: [],
    remoteTools: [],
    remoteToolCatalog: [],
    remoteToolConfig: null,
    turnContext: {
      logicalTaskId: "public-chat-turn:1",
      publicTurnId: "public-chat-turn:1",
    },
    raw: { turnDisplayText: "你是谁？" },
  };
}

test("returns a durable idle snapshot before the first Harness turn", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tapcanvas-harness-lifecycle-"));
  try {
    const store = new HarnessChatLifecycleStore(root);
    assert.deepEqual(
      await store.status("user-1", "project:1:flow:1:lane:general"),
      {
        sessionId: "project:1:flow:1:lane:general",
        durable: true,
        activeTurn: false,
        turn: null,
      },
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("isolates concurrent sessions and aborts only the superseded turn in the same session", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tapcanvas-harness-isolation-"));
  try {
    const store = new HarnessChatLifecycleStore(root);
    const sessionA = request();
    const sessionB = { ...request(), sessionId: "project:2:flow:2:lane:general", turnContext: { logicalTaskId: "public-chat-turn:2", publicTurnId: "public-chat-turn:2" } };
    const first = await store.begin(sessionA);
    const other = await store.begin(sessionB);

    // 另一个会话的 interrupt 不会影响本会话。
    const interruptedOther = await store.interrupt({
      userId: "user-1",
      sessionId: other.sessionId,
      turnId: other.turnId,
      reasonCode: "chat_turn_user_interrupt",
    });
    assert.equal(interruptedOther.interrupted, true);
    assert.equal(other.signal.aborted, true);
    assert.equal(first.signal.aborted, false);
    assert.equal((await store.status("user-1", first.sessionId)).activeTurn, true);

    // 同一会话的新回合会中止旧回合并接管 active 状态。
    const second = await store.begin({
      ...sessionA,
      turnContext: { logicalTaskId: "public-chat-turn:1b", publicTurnId: "public-chat-turn:1b" },
    });
    assert.equal(first.signal.aborted, true);
    assert.equal(second.signal.aborted, false);
    const status = await store.status("user-1", first.sessionId);
    assert.equal(status.turn?.turnId, "public-chat-turn:1b");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("persists the exact running turn and exposes an interruptible controller", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tapcanvas-harness-lifecycle-"));
  try {
    const store = new HarnessChatLifecycleStore(root);
    const lease = await store.begin(request());
    const running = await store.status("user-1", lease.sessionId);
    assert.equal(running.activeTurn, true);
    assert.equal(running.turn?.turnId, "public-chat-turn:1");
    assert.equal(
      (running.turn?.logicalTaskState as Record<string, unknown>).physicalRunStatus,
      "running",
    );

    const interrupted = await store.interrupt({
      userId: "user-1",
      sessionId: lease.sessionId,
      turnId: lease.turnId,
      reasonCode: "chat_turn_user_interrupt",
    });
    assert.equal(interrupted.interrupted, true);
    assert.equal(interrupted.snapshot.activeTurn, false);
    assert.equal(lease.signal.aborted, true);

    const reloaded = new HarnessChatLifecycleStore(root);
    const persisted = await reloaded.status("user-1", lease.sessionId);
    assert.equal(persisted.activeTurn, false);
    assert.equal(
      (persisted.turn?.logicalTaskState as Record<string, unknown>).status,
      "cancelled",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("does not report a persisted running checkpoint as live after Bridge restart", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "tapcanvas-harness-lifecycle-"));
  try {
    const firstProcess = new HarnessChatLifecycleStore(root);
    const lease = await firstProcess.begin(request());

    const restartedProcess = new HarnessChatLifecycleStore(root);
    const recovered = await restartedProcess.status("user-1", lease.sessionId);
    assert.equal(recovered.activeTurn, false);
    assert.equal(
      (recovered.turn?.logicalTaskState as Record<string, unknown>).status,
      "failed",
    );
    assert.equal(
      (recovered.turn?.logicalTaskState as Record<string, unknown>).reasonCode,
      "deepseek_harness_process_restarted",
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('provider physical interruption suspends without logical cancellation or invented recovery and ignores its late callbacks', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tapcanvas-physical-interrupt-'));
  try {
    const store = new HarnessChatLifecycleStore(root);
    const lease = await store.begin(request());
    const result = await store.interrupt({ userId: 'user-1', sessionId: lease.sessionId, turnId: lease.turnId, reasonCode: 'provider_stream_interrupted' });
    assert.equal(result.snapshot.turn?.state, 'suspended');
    assert.equal((result.snapshot.turn?.logicalTaskState as Record<string, unknown>).status, 'active');
    assert.equal((result.snapshot.turn?.logicalTaskState as Record<string, unknown>).deliveryStatus, 'pending');
    assert.equal(result.snapshot.turn?.recoveryAvailable, undefined);
    assert.equal(result.snapshot.turn?.recoveryCheckpoint ?? null, null);
    await store.fail('user-1', lease.sessionId, new Error('late abort callback'), lease.turnId);
    assert.deepEqual(await store.status('user-1', lease.sessionId), result.snapshot);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('persists upstream failure details in the user-visible status summary', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'tapcanvas-provider-failure-'));
  try {
    const store = new HarnessChatLifecycleStore(root);
    const lease = await store.begin(request());
    const { HarnessEventProjector } = await import('./event-projector.js');
    await store.complete('user-1', lease.sessionId, {
      response: { trace: { runOutcome: { status: 'failed', reason: 'deepseek_harness_provider_error', message: '403: token quota is not enough' } } },
      text: '', completed: false, projector: new HarnessEventProjector(lease.sessionId, () => {}),
    }, lease.turnId);
    const status = await new HarnessChatLifecycleStore(root).status('user-1', lease.sessionId);
    assert.equal(status.turn?.state, 'failed');
    // 用户可见摘要使用可读中文，不外露内部错误代号，并保留脱敏请求 ID。
    assert.equal(
      status.turn?.lastConfirmedSummary,
      '小 T 当前回合失败：模型服务额度或频率受限，请稍后重试（请求 ID：public-chat-turn:1）',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('maps pool, proxy and incomplete-run failures to readable Chinese summaries', async () => {
  const { formatHarnessFailureSummary, maskRequestId } = await import('./failure-message.js');
  assert.equal(
    formatHarnessFailureSummary({
      reasonCode: 'deepseek_harness_provider_error',
      message: '400: {"message":"No enabled accounts, import cookies first"}',
      requestId: 'public-chat-turn:14da1fd220166dbd00423c86d5f01f3b2b413408fc027b507529a251e77d0952',
    }),
    '模型号池暂无可用账号，请稍后重试（请求 ID：public-chat-turn:14da1fd2…7d0952）',
  );
  assert.equal(
    formatHarnessFailureSummary({
      reasonCode: 'deepseek_harness_provider_error',
      message: 'All accounts are temporarily busy or cooling down, retry later',
    }),
    '模型号池全部账号暂时繁忙或冷却中，请稍后重试',
  );
  assert.equal(
    formatHarnessFailureSummary({ reasonCode: 'deepseek_harness_provider_error', message: 'proxy_err: HTTP CONNECT failed' }),
    '模型服务网络代理异常，请稍后重试',
  );
  assert.equal(
    formatHarnessFailureSummary({ reasonCode: 'deepseek_harness_turn_incomplete' }),
    '模型服务未完成本轮回复，请稍后重试',
  );
  assert.equal(formatHarnessFailureSummary({ reasonCode: 'deepseek_harness_provider_error' }), '模型服务暂时不可用，请稍后重试');
  assert.equal(maskRequestId('public-chat-turn:short'), 'public-chat-turn:short');
});
