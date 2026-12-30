// CESH-121 实机截图：登录态首页工作台（状态总览 / 最近画布 / 精选横滑 / 一键成片来源 / 启航进度）。
// 前置：web dev server（默认 http://localhost:5281）已启动并代理到 hono-api。
// 用法：node scripts/cesh121-home-screenshots.mjs   （输出目录 SHOT_DIR，默认 /tmp/cesh121-shots）
//
// 登录态说明：优先用真实账号走 /auth/login（只读浏览，不写业务数据）；
// 密码登录关闭或失败时退回 CESH-131 的做法：page.route 注入 /auth/session 与首页接口的样例响应，只渲染真实前端、不写库。
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

// 应用会把 127.0.0.1 规范化为 localhost，baseURL 直接用 localhost 免得 localStorage/cookie 落在两个 origin。
const WEB_BASE = process.env.WEB_BASE || "http://localhost:5281";
const SHOT_DIR = process.env.SHOT_DIR || "/tmp/cesh121-shots";
const LOGIN_USER = process.env.SHOT_LOGIN_USER || "admin";
const LOGIN_PASSWORD = process.env.SHOT_LOGIN_PASSWORD || "123456";

const SAMPLE_USER = { sub: "cesh121-shots", login: "cesh121_shots", name: "CESH-121 截图", role: "admin", guest: false };

const project = (id, name, updatedAt, patch = {}) => ({
  id, name, createdAt: "2026-12-01T08:00:00.000Z", updatedAt, access: "owner", projectKind: "creative", ...patch,
});
const SAMPLE_PROJECTS = [
  project("prj-01", "雨夜侦探 · 第一章分镜", "2026-12-30T13:20:00.000Z", { templateCoverUrl: "" }),
  project("prj-02", "国风奇幻漫剧设定", "2026-12-29T09:41:00.000Z"),
  project("prj-03", "银环海岸概念短片", "2026-12-28T22:05:00.000Z", { teamShared: true }),
  project("prj-04", "赛博朋克巷口 15s", "2026-12-27T16:12:00.000Z"),
  project("prj-05", "产品口播 · 短剧带货", "2026-12-26T10:00:00.000Z"),
];
const baseTask = { vendor: "muse", kind: "text_to_video", assetCount: 0, assets: [], prompt: null, errorMessage: null, nodeId: null, chapterId: null, createdAt: "2026-12-30T12:00:00.000Z", updatedAt: "2026-12-30T12:00:00.000Z", notificationId: null, readAt: null };
const SAMPLE_INBOX = {
  items: [
    { ...baseTask, taskId: "t1", status: "running" },
    { ...baseTask, taskId: "t2", status: "queued" },
    { ...baseTask, taskId: "t3", status: "succeeded", notificationId: "n1", readAt: null },
  ],
  nextCursor: null,
  unreadCount: 3,
};
const published = (id, name, type, duration, cover) => ({
  id, name, type, url: `/assets/local/${id}.mp4`, thumbnailUrl: cover, duration,
  createdAt: "2026-12-20T08:00:00.000Z", ownerName: "织梦工坊",
});
const SAMPLE_PUBLISHED = [
  published("v1", "雨夜古巷 · 一句话成片", "video", 15, "/theme-assets/ambient-lightwell.webp"),
  published("v2", "提灯女子推开木门", "video", 83, "/theme-assets/ambient-cloud-ridge.webp"),
  published("v3", "末班地铁 · 女孩与倒影", "video", 6, "/theme-assets/empty-text-to-image.webp"),
  published("v4", "破庙雷雨 · 断剑少年", "video", 10, "/theme-assets/skill-character.webp"),
];
const SAMPLE_SHOWCASE_SLOT = {
  version: 1, startAt: "2026-12-01T00:00:00.000Z", endAt: "2027-01-01T00:00:00.000Z", weights: {},
  assets: [
    { id: "s1", name: "银环海岸", url: "/assets/local/s1.mp4", posterUrl: "/theme-assets/ambient-silver-tide.webp", caption: "银环海岸 · 预告片" },
    { id: "s2", name: "光井阶梯", url: "/assets/local/s2.mp4", posterUrl: "/theme-assets/ambient-lightwell.webp", caption: "光井阶梯" },
  ],
  projects: [{ id: "t1", name: "国风漫剧模板", description: null, coverUrl: "/theme-assets/skill-screenplay.webp" }],
};

const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function shot(page, name) {
  const file = path.join(SHOT_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`[shot] ${file}`);
}

async function newPage(browser, { width = 1440, height = 900 } = {}) {
  // dev 模式注册的 PWA service worker 会接管 fetch，page.route 拦不到；截图时直接屏蔽。
  const context = await browser.newContext({ baseURL: WEB_BASE, viewport: { width, height }, serviceWorkers: "block" });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log(`[pageerror] ${error.message}`));
  return { context, page };
}

// 真实登录：HttpOnly cookie 由 context.request 落进同一个 context；
// 门户只在 localStorage 缓存用户（hydrate 由画布侧 GithubGate 触发），所以再补写 tap_user 让登录态与表单登录一致。
async function loginForReal(context, page) {
  const response = await context.request.post(`${WEB_BASE}/api/auth/login`, { data: { username: LOGIN_USER, password: LOGIN_PASSWORD } });
  if (!response.ok()) {
    console.log(`[info] real login failed: ${response.status()} ${response.url()}`);
    return false;
  }
  const session = await (await context.request.get(`${WEB_BASE}/api/auth/session`)).json();
  await page.addInitScript(({ user }) => {
    if (!window.localStorage.getItem("tap_user")) window.localStorage.setItem("tap_user", JSON.stringify(user));
  }, { user: session.user });
  return true;
}

// 退路：注入登录会话与首页会读的接口样例，其余接口照常打真实后端。
async function injectSampleSession(page) {
  await page.addInitScript(({ user }) => {
    document.cookie = "tap_session_present=1; Path=/; SameSite=Lax";
    window.localStorage.setItem("tap_user", JSON.stringify(user));
  }, { user: SAMPLE_USER });
  await page.route("**/api/auth/session", (route) => json(route, { authenticated: true, user: SAMPLE_USER }));
  await page.route("**/api/auth/refresh", (route) => route.fulfill({ status: 401, body: "" }));
  await page.route("**/api/projects?*", (route) => json(route, { items: SAMPLE_PROJECTS, nextCursor: null }));
  await page.route("**/api/projects/*/chapters", (route) => json(route, [
    { id: "c1", projectId: "prj-01", index: 1, title: "雨夜来客", sortOrder: 0, status: "draft" },
    { id: "c2", projectId: "prj-01", index: 2, title: "巷口追逐", sortOrder: 1, status: "draft" },
  ]));
  await page.route("**/api/assets?*", (route) => json(route, { items: [], nextCursor: null }));
  await page.route("**/api/tasks/inbox*", (route) => json(route, SAMPLE_INBOX));
  await page.route("**/api/assets/published*", (route) => json(route, SAMPLE_PUBLISHED));
  await page.route("**/api/assets/homepage-carousel", (route) => json(route, { slides: [] }));
  await page.route("**/api/assets/homepage-decoration", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/site/showcase*", (route) => json(route, { items: {}, serverTime: new Date().toISOString() }));
}

// 只替换精选相关的三个只读接口，用样例数据展示精选横滑；画布 / 任务 / 会话仍走真实后端。
async function injectSampleShowcase(page) {
  await page.route("**/api/assets/published*", (route) => json(route, SAMPLE_PUBLISHED));
  await page.route("**/api/assets/homepage-carousel", (route) => json(route, { slides: [] }));
  await page.route("**/api/site/showcase*", (route) => json(route, { items: { "home-showcase": SAMPLE_SHOWCASE_SLOT }, serverTime: new Date().toISOString() }));
}

async function waitWorkbench(page) {
  await page.goto("/home", { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.locator(".neo-home.is-workbench .somnia-status").waitFor({ timeout: 45_000 });
  // 等最近画布与精选横滑结束加载，再给图片一点时间。
  await page.waitForFunction(() => {
    const band = document.querySelector(".somnia-band--canvas");
    const showcase = document.querySelector(".somnia-band--showcase");
    const busy = document.querySelector('.somnia-home-band [aria-busy="true"]');
    return band && !busy && (!showcase || !showcase.getAttribute("aria-busy"));
  }, null, { timeout: 45_000 });
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(1200);
}

// 首进画布的 spotlight 引导（CESH-122）会盖在截图上，跳过再拍。
async function skipFeatureTour(page) {
  const skip = page.locator(".feature-tour .feature-tour-skip");
  await skip.waitFor({ timeout: 6000 }).catch(() => {});
  if (await skip.count()) await skip.click();
}

async function logWorkbenchFacts(page) {
  const facts = await page.evaluate(() => ({
    status: Array.from(document.querySelectorAll(".somnia-status__item")).map((node) => node.textContent?.trim()),
    recentCards: document.querySelectorAll(".somnia-home-band .canvas-hub-card:not(.canvas-hub-card--create):not(.canvas-hub-card--skeleton)").length,
    createCard: document.querySelectorAll(".somnia-home-band .canvas-hub-card--create").length,
    showcaseCards: document.querySelectorAll(".somnia-showcase__card:not(.is-skeleton)").length,
    showcaseBand: Boolean(document.querySelector(".somnia-band--showcase")),
    entryCards: Array.from(document.querySelectorAll(".somnia-entry-card__title")).map((node) => node.textContent),
    sidebarGroups: Array.from(document.querySelectorAll(".somnia-sidebar__group-label")).map((node) => node.textContent),
    onboarding: document.querySelector(".somnia-onboarding")?.textContent?.trim() ?? null,
    viewportScrollHeight: document.querySelector(".neo-home__viewport")?.scrollHeight ?? null,
    viewportClientHeight: document.querySelector(".neo-home__viewport")?.clientHeight ?? null,
    lowerHalfFill: (() => {
      const viewport = document.querySelector(".neo-home__viewport");
      if (!viewport) return null;
      const box = viewport.getBoundingClientRect();
      // 下半屏（450–900）内被内容元素覆盖的纵向区间：取最后一个内容带的底边。
      const tail = viewport.querySelector(".somnia-tail");
      const last = tail?.lastElementChild;
      return last ? Math.round(last.getBoundingClientRect().bottom - box.top) : null;
    })(),
  }));
  console.log(`[facts] ${JSON.stringify(facts)}`);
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

  // 1) 登录态首页工作台（1440×900 首屏 + 整页展开）
  {
    const { context, page } = await newPage(browser);
    const realLogin = await loginForReal(context, page);
    if (!realLogin) await injectSampleSession(page);
    console.log(`[info] session source: ${realLogin ? "real login" : "route-injected sample"}`);
    await waitWorkbench(page);
    await logWorkbenchFacts(page);
    await shot(page, "01-home-workbench-1440x900");

    // 整页：首页在 .neo-home__viewport 内滚动，把视口拉到内容高度再截一张。
    const fullHeight = await page.evaluate(() => Math.ceil(document.querySelector(".neo-home__viewport")?.scrollHeight ?? 900));
    await page.setViewportSize({ width: 1440, height: Math.min(Math.max(fullHeight, 900), 2200) });
    await page.waitForTimeout(600);
    await shot(page, "02-home-workbench-full");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(300);

    // 最近画布：切到「协作」
    const collabTab = page.getByRole("tab", { name: "协作" });
    if (await collabTab.count()) {
      await collabTab.click();
      await page.waitForTimeout(500);
      await shot(page, "03-home-recent-collab");
      await page.getByRole("tab", { name: "全部" }).click();
    }

    // 一键成片来源选择
    await page.getByRole("button", { name: "一键成片", exact: true }).click();
    await page.getByRole("dialog", { name: "一键成片" }).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(400);
    await shot(page, "04-home-film-launcher-idea");
    await page.getByRole("tab", { name: "当前章节" }).click();
    await page.waitForTimeout(1500);
    await shot(page, "05-home-film-launcher-chapter");
    await page.getByRole("tab", { name: "小说按章" }).click();
    await page.waitForTimeout(300);
    await shot(page, "06-home-film-launcher-novel");
    await page.getByRole("button", { name: "取消" }).click();
    await page.waitForTimeout(300);

    // 启航进度：折叠态
    const onboardingToggle = page.getByRole("button", { name: /^启航进度/ });
    if (await onboardingToggle.count()) {
      await onboardingToggle.click();
      await page.waitForTimeout(300);
      await shot(page, "07-home-onboarding-collapsed");
      await onboardingToggle.click();
    }
    await context.close();
  }

  // 1b) 一键成片来源落到已有画布：画布剧本 → 一键成片工作台打开；小说按章 → 资产抽屉「目录」页打开（只读，不新建画布）
  {
    const { context, page } = await newPage(browser);
    const realLogin = await loginForReal(context, page);
    if (!realLogin) await injectSampleSession(page);
    await waitWorkbench(page);
    await page.getByRole("button", { name: "一键成片", exact: true }).click();
    await page.getByRole("tab", { name: "画布剧本" }).click();
    await page.getByRole("button", { name: "打开画布" }).click();
    await page.waitForURL(/\/studio\?projectId=/, { timeout: 30_000 });
    await page.locator('[role="dialog"][aria-label="一键成片工作台"]').waitFor({ timeout: 60_000 }).catch(() => console.log("[warn] film hub dialog not visible"));
    await skipFeatureTour(page);
    await page.waitForTimeout(2500);
    console.log(`[e2e] script → ${page.url()} | film hub: ${await page.locator('[role="dialog"][aria-label="一键成片工作台"]').count()}`);
    await shot(page, "11-canvas-film-dock-from-home");
    await context.close();

    const second = await newPage(browser);
    const loggedIn = await loginForReal(second.context, second.page);
    if (!loggedIn) await injectSampleSession(second.page);
    await waitWorkbench(second.page);
    await second.page.getByRole("button", { name: "一键成片", exact: true }).click();
    await second.page.getByRole("tab", { name: "小说按章" }).click();
    await second.page.getByRole("combobox", { name: "选择画布" }).selectOption({ index: 1 });
    await second.page.getByRole("button", { name: "去上传小说" }).click();
    await second.page.waitForURL(/\/studio\?projectId=/, { timeout: 30_000 });
    await second.page.locator(".asset-manager-drawer").waitFor({ timeout: 60_000 }).catch(() => console.log("[warn] asset drawer not visible"));
    await skipFeatureTour(second.page);
    await second.page.waitForTimeout(2500);
    console.log(`[e2e] novel → ${second.page.url()} | asset drawer: ${await second.page.locator(".asset-manager-drawer").count()} | catalog tab active: ${await second.page.locator(".asset-manager-drawer__tab.is-active").textContent().catch(() => "n/a")}`);
    await shot(second.page, "12-canvas-asset-catalog-from-home");
    await second.context.close();
  }

  // 2) 登录态 + 精选横滑样例数据：门面位 / 首页精选成片都有内容时的整页
  {
    const { context, page } = await newPage(browser);
    const realLogin = await loginForReal(context, page);
    if (!realLogin) await injectSampleSession(page);
    await injectSampleShowcase(page);
    await waitWorkbench(page);
    await logWorkbenchFacts(page);
    await shot(page, "09-home-workbench-showcase-1440x900");
    const fullHeight = await page.evaluate(() => Math.ceil(document.querySelector(".neo-home__viewport")?.scrollHeight ?? 900));
    await page.setViewportSize({ width: 1440, height: Math.min(Math.max(fullHeight, 900), 2200) });
    await page.waitForTimeout(600);
    await shot(page, "10-home-workbench-showcase-full");
    await context.close();
  }

  // 3) 游客态首页（真实后端，不登录）：确认入口卡与氛围图同样换成新主题素材
  {
    const { context, page } = await newPage(browser);
    await page.goto("/home", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator(".somnia-entry-card").first().waitFor({ timeout: 45_000 });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await shot(page, "08-home-guest-1440x900");
    await context.close();
  }

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
