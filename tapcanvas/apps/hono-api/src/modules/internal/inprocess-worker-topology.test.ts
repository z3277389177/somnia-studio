import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const workingDirectory = process.cwd();
const repositoryRoot = fs.existsSync(path.resolve(workingDirectory, "apps/hono-api/package.json"))
  ? workingDirectory
  : path.resolve(workingDirectory, "../..");

function read(relativePath: string): string {
  return fs.readFileSync(path.resolve(repositoryRoot, relativePath), "utf8");
}

describe("background worker deployment ownership", () => {
  it("does not expose the legacy HTTP-callback worker command", () => {
    const packageJson = read("apps/hono-api/package.json");
    expect(packageJson).not.toContain('"credit-finalizer:worker"');
  });

  it("builds and exposes the shared in-process worker healthcheck entrypoint", () => {
    const buildScript = read("apps/hono-api/scripts/build.mjs");
    const packageJson = read("apps/hono-api/package.json");
    const envExample = read("apps/hono-api/.env.example");

    expect(buildScript).toContain("'inprocess-worker-healthcheck':");
    expect(packageJson).toContain(
      '"inprocess:worker:health": "node dist/inprocess-worker-healthcheck.js"',
    );
    expect(envExample).toContain("INPROCESS_MEDIA_RECOVERY_EVERY_MS=60000");
    expect(envExample).not.toContain("VIDEO_RUN_DRIVER_EVERY_MS");
  });

  it("keeps durable delivery closure on a dedicated short-interval worker lane", () => {
    const worker = read("apps/hono-api/scripts/inprocess-worker.ts");
    const tasks = read("apps/hono-api/src/modules/internal/inprocess-tasks.ts");

    expect(worker).toContain('const asyncContinuationSweepQueueName = "tapcanvas-inprocess-async-continuation-sweep"');
    expect(worker).toContain('readIntEnv("INPROCESS_ASYNC_CONTINUATION_SWEEP_EVERY_MS", 5_000)');
    expect(worker).toContain("runAsyncAgentContinuationSweepTick(env)");
    expect(tasks).toContain("export async function runAsyncAgentContinuationSweepTick");
    const videoDriveBody = tasks.slice(tasks.indexOf("export async function runVideoDriveTick"));
    expect(videoDriveBody).not.toContain("sweepReadyAsyncAgentContinuations(c");
  });

  it("gives durable workflow restart recovery one dedicated queue-worker owner", () => {
    const main = read("apps/hono-api/src/main.ts");
    const nodeEnv = read("apps/hono-api/src/platform/node/node-env.ts");
    const inprocessWorker = read("apps/hono-api/scripts/inprocess-worker.ts");
    const workflowWorker = read("apps/hono-api/scripts/workflow-runtime-worker.ts");
    const restoreCall = "await restorePersistedWorkflowState(env);";

    expect(main).not.toContain(restoreCall);
    expect(main).not.toContain("handleWorkflowNodeJob");
    expect(workflowWorker).toContain(restoreCall);
    expect(workflowWorker.indexOf(restoreCall)).toBeLessThan(
      workflowWorker.indexOf("const consumer = createRedisWorkflowNodeQueueConsumer"),
    );
    expect(workflowWorker).toContain("delete process.env.WORKFLOW_RUNTIME_REMOTE_BASE_URL");
    expect(workflowWorker).toContain("acquireWorkflowRuntimeOwnership");
    expect(workflowWorker).toContain("handleWorkflowNodeJob(env, job)");
    expect(inprocessWorker).not.toContain("restorePersistedWorkflowState");
    expect(nodeEnv).toContain("createRedisWorkflowNodeQueueProducer");
    expect(nodeEnv).not.toContain("createLocalWorkflowNodeQueue");
    expect(nodeEnv).not.toContain("setTimeout(() => {\n\t\tvoid (async () => {\n\t\t\tconst recovery = await recoverInterruptedWorkflowExecutions(env);");
  });
});
