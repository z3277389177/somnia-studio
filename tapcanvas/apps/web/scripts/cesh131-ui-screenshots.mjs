// CESH-131 实机截图：音色库 / 创作记忆门户页。
// 前置：web dev server（默认 http://127.0.0.1:5275）已启动并代理到 hono-api。
// 用法：node scripts/cesh131-ui-screenshots.mjs   （输出目录 SHOT_DIR，默认 /tmp/cesh131-shots）
//
// 登录态说明：Web 端会话是 HttpOnly cookie（/auth/session），脚本环境拿不到真实登录态，
// 因此登录态截图用 page.route 注入 /auth/session 与 /memory/search 的样例响应，只渲染真实前端、不写库。
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

// 应用会把 127.0.0.1 规范化为 localhost，baseURL 直接用 localhost 免得 localStorage/cookie 落在两个 origin。
const WEB_BASE = process.env.WEB_BASE || "http://localhost:5275";
const SHOT_DIR = process.env.SHOT_DIR || "/tmp/cesh131-shots";

const SAMPLE_USER = { sub: "cesh131-shots", login: "cesh131_shots", name: "CESH-131 截图", role: "admin", guest: false };

const sample = (id, scopeType, scopeId, memoryType, title, summaryText, tags, content, updatedAt) => ({
  id, scopeType, scopeId, memoryType, title, summaryText, content, importance: 0.8, status: "active",
  createdAt: "2026-12-20T02:00:00.000Z", updatedAt, tags,
});
const SAMPLE_MEMORIES = [
  sample("m1", "user", "u-1", "preference", "配色偏好", "夜景戏偏好低饱和冷色调，高光克制，不要霓虹过曝。", ["style", "color"], { kind: "preference" }, "2026-12-30T09:12:00.000Z"),
  sample("m2", "user", "u-1", "preference", "节奏偏好", "对白节奏偏快，单镜头不超过 6 秒，转场用硬切。", ["pacing"], { kind: "preference" }, "2026-12-29T14:40:00.000Z"),
  sample("m3", "project", "prj-01", "domain_fact", "主角设定", "李长安：32 岁，刑警，左手旧伤；雨天会复发。", ["character", "li-changan"], { kind: "character_fact", age: 32, traits: ["冷静", "执拗"] }, "2026-12-30T11:03:00.000Z"),
  sample("m4", "project", "prj-01", "artifact_ref", "storyboard chunk 2 tail frame", "book=bk-01 chunk=2 shots=7-12 tailFrame=https://cdn.example.invalid/tail-02.png", ["storyboard", "tail-frame", "continuity"], { kind: "storyboard_chunk_tail_frame", chunkIndex: 2, shotStart: 7, shotEnd: 12, frameUrls: ["https://cdn.example.invalid/f07.png", "https://cdn.example.invalid/f08.png"] }, "2026-12-28T18:25:00.000Z"),
  sample("m5", "book", "bk-01", "summary", "book storyboard rollup chunk 2", "本书最近一次 continuity 产出为 chunk 2（镜头 7-12），尾帧可直接承接后续分组。", ["storyboard", "rollup"], { kind: "storyboard_book_rollup", frameCount: 6 }, "2026-12-28T18:26:00.000Z"),
  sample("m6", "session", "home:11111111-1111-4111-8111-111111111111", "summary", "session rollup", "用户最近请求：把第 2 章雨夜出殡拆成 12 个镜头，先出分镜表。", ["conversation", "rollup", "session"], { kind: "conversation_rollup", recentTurns: ["user: 拆分第 2 章", "assistant: 已生成 12 个镜头"] }, "2026-12-30T16:50:00.000Z"),
];

async function shot(page, name) {
  const file = path.join(SHOT_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`[shot] ${file}`);
}

async function newPage(browser, { authed = false } = {}) {
  // dev 模式注册的 PWA service worker 会接管 fetch，page.route 拦不到；截图时直接屏蔽。
  const context = await browser.newContext({ baseURL: WEB_BASE, viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const page = await context.newPage();
  if (authed) {
    await page.addInitScript(({ user }) => {
      document.cookie = "tap_session_present=1; Path=/; SameSite=Lax";
      window.localStorage.setItem("tap_user", JSON.stringify(user));
    }, { user: SAMPLE_USER });
    await page.route("**/api/auth/session", (route) => route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true, user: SAMPLE_USER }),
    }));
    await page.route("**/api/auth/refresh", (route) => route.fulfill({ status: 401, body: "" }));
  }
  return { context, page };
}

async function main() {
  await fs.mkdir(SHOT_DIR, { recursive: true });
  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const executablePath = await fs.access(chromePath).then(() => chromePath).catch(() => undefined);
  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: executablePath ? ["--no-sandbox", "--disable-gpu"] : undefined,
  });

  // 1) 游客态（真实后端）
  {
    const { context, page } = await newPage(browser);
    await page.goto("/voices", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.getByRole("heading", { name: "音色库" }).waitFor({ timeout: 30_000 });
    await page.locator(".voice-card").first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await shot(page, "01-voices-guest");
    await page.getByRole("tab", { name: /克隆我的声音/ }).click();
    await page.getByText("用你自己的声音配音").waitFor({ timeout: 10_000 });
    await shot(page, "02-voices-clone-tab-guest");
    await context.close();
  }

  // 2) 登录态：音色库筛选 / 去画布配音入口 / 克隆 tab
  {
    const { context, page } = await newPage(browser, { authed: true });
    await page.goto("/voices", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator(".voice-card__use").first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(800);
    await shot(page, "03-voices-authed");
    const sceneChip = page.getByRole("group", { name: "场景" }).getByRole("button", { name: "角色扮演" });
    if (await sceneChip.count()) {
      await sceneChip.click();
      await page.waitForTimeout(400);
      await page.getByRole("group", { name: "风格" }).getByRole("button", { name: "温柔" }).click().catch(() => {});
      await page.waitForTimeout(400);
      await shot(page, "04-voices-filtered");
    }
    await page.getByRole("group", { name: "风格" }).getByRole("button", { name: "全部" }).click().catch(() => {});
    await page.getByRole("group", { name: "场景" }).getByRole("button", { name: "全部场景" }).click().catch(() => {});
    await page.getByRole("tab", { name: /克隆我的声音/ }).click();
    await page.getByText("用你自己的声音配音").waitFor({ timeout: 10_000 });
    await shot(page, "05-voices-clone-tab-authed");
    await context.close();
  }

  // 3) 创作记忆：真实后端（通常为空）+ 注入样例后的有数据态
  {
    const { context, page } = await newPage(browser, { authed: true });
    await page.goto("/memory", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.getByRole("heading", { name: "创作记忆" }).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    await shot(page, "06-memory-real-backend");
    console.log(`[info] memory cards (real backend): ${await page.locator(".memory-card").count()}`);

    await page.route("**/api/memory/search", (route) => route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ items: SAMPLE_MEMORIES }),
    }));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".memory-card").first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(600);
    await shot(page, "07-memory-with-entries");
    await page.locator(".memory-card").nth(2).locator(".memory-card__headline").click();
    await page.waitForTimeout(300);
    await shot(page, "08-memory-expanded");
    await page.locator(".memory-library__filter-row").first().getByRole("button", { name: "项目" }).click();
    await page.waitForTimeout(400);
    await shot(page, "09-memory-filtered-project");
    await page.locator(".memory-library__filter-row").first().getByRole("button", { name: "全部" }).click();
    await page.locator(".memory-card").first().getByRole("button", { name: "编辑记忆" }).click();
    await page.waitForTimeout(400);
    await shot(page, "10-memory-edit-dialog");
    await page.getByRole("dialog", { name: "编辑记忆" }).getByRole("button", { name: "关闭" }).click();
    await page.locator(".memory-card").first().getByRole("button", { name: "删除记忆" }).click();
    await page.waitForTimeout(400);
    await shot(page, "11-memory-delete-confirm");
    await page.getByRole("dialog", { name: "删除记忆" }).getByRole("button", { name: "取消" }).click();
    await context.close();
  }

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
