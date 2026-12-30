// CESH-128 实机截图：游客轻量官网首屏（LandingPage）与登录态直达 /home。
// 前置：web dev server（默认 http://localhost:5177）已启动并代理到 hono-api。
// 用法：node scripts/cesh128-landing-screenshots.mjs   （输出目录 SHOT_DIR，默认 /tmp/cesh128-shots）
//
// 登录态说明：Web 端会话是 HttpOnly cookie（/auth/session），脚本环境拿不到真实登录态，
// 因此登录态截图用 page.route 注入 /auth/session 与 /auth/refresh 的样例响应，只渲染真实前端、不写库。
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

// 应用会把 127.0.0.1 规范化为 localhost，baseURL 直接用 localhost 免得 cookie/localStorage 落在两个 origin。
const WEB_BASE = process.env.WEB_BASE || "http://localhost:5177";
const SHOT_DIR = process.env.SHOT_DIR || "/tmp/cesh128-shots";

const SAMPLE_USER = { sub: "cesh128-shots", login: "cesh128_shots", name: "CESH-128 截图", role: "admin", guest: false };
const SESSION_BODY = JSON.stringify({ authenticated: true, user: SAMPLE_USER });

async function shot(page, name, { fullPage = false } = {}) {
  const file = path.join(SHOT_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage });
  console.log(`[shot] ${file}`);
}

async function newPage(browser, { authed = false, viewport = { width: 1440, height: 900 } } = {}) {
  // dev 模式注册的 PWA service worker 会接管 fetch，page.route 拦不到；截图时直接屏蔽。
  const context = await browser.newContext({ baseURL: WEB_BASE, viewport, serviceWorkers: "block" });
  const page = await context.newPage();
  if (authed) {
    await page.addInitScript(({ user }) => {
      document.cookie = "tap_session_present=1; Path=/; SameSite=Lax";
      window.localStorage.setItem("tap_user", JSON.stringify(user));
    }, { user: SAMPLE_USER });
    await page.route("**/api/auth/session", (route) => route.fulfill({
      status: 200, contentType: "application/json", body: SESSION_BODY,
    }));
    // 业务接口没有真实 cookie 会回 401，刷新成功即可让注入的登录态保持稳定。
    await page.route("**/api/auth/refresh", (route) => route.fulfill({
      status: 200, contentType: "application/json", body: SESSION_BODY,
    }));
    // 注入会话下没有真实数据的鉴权接口（账户概览、模型列表）直接中断，避免 401 触发登录过期提示。
    await page.route(/\/api\/(account|muse-models)(\/|\?|$)/, (route) => route.abort());
    // 首页唯一的鉴权读取「最近会话」给空列表。
    await page.route("**/api/memory/home-sessions", (route) => route.fulfill({
      status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }),
    }));
  }
  return { context, page };
}

async function waitLandingReady(page) {
  await page.locator(".lp-hero__title").waitFor({ timeout: 60_000 });
  await page.locator(".lp-theatre__thumb:not(.lp-theatre--skeleton *)").first().waitFor({ timeout: 30_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(600);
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

  // 1) 游客首屏与完整长图（真实后端公开接口）
  {
    const { context, page } = await newPage(browser);
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await waitLandingReady(page);
    if (new URL(page.url()).pathname !== "/") throw new Error(`guest / should stay on the landing page, got ${page.url()}`);
    await shot(page, "01-landing-guest-1440x900");
    await shot(page, "02-landing-guest-full", { fullPage: true });
    const theatreTitles = await page.locator(".lp-theatre__thumb span").allTextContents();
    console.log(`[info] showcase items: ${theatreTitles.join(" | ")}`);
    console.log(`[info] credit examples: ${(await page.locator(".lp-plan__examples li").allTextContents()).join(" | ")}`);
    console.log(`[info] plan entries: ${(await page.locator(".lp-plan__entry").allTextContents()).join(" | ")}`);

    // 2) 交互式演示：切换到「一键成片」
    await page.getByRole("tab", { name: "一键成片" }).click();
    await page.waitForTimeout(700);
    await shot(page, "03-landing-preview-film-tab");

    // 3) 精选成片：切换关键帧并页内试看
    await page.locator("#showcase").scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot(page, "04-landing-showcase");
    await page.locator(".lp-theatre__thumb").nth(4).click();
    await page.getByRole("button", { name: "试看" }).click();
    await page.getByRole("dialog", { name: /试看/ }).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(900);
    await shot(page, "05-landing-showcase-preview-dialog");
    await page.keyboard.press("Escape");

    // 4) 透明计费与收尾 CTA
    await page.locator("#pricing").scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot(page, "06-landing-pricing");
    await page.locator(".lp-closing").scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await shot(page, "07-landing-closing-footer");

    // 5) 免费开始 → 注册 / 登录层
    await page.evaluate(() => window.scrollTo({ top: 0 }));
    await page.getByRole("button", { name: "免费开始" }).first().click();
    await page.locator(".tc-login").waitFor({ timeout: 15_000 });
    await page.waitForTimeout(800);
    await shot(page, "08-landing-register-overlay");
    await context.close();
  }

  // 6) 登录态访问 / 直达 /home 工作台
  {
    const { context, page } = await newPage(browser, { authed: true });
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.waitForURL((url) => url.pathname === "/home", { timeout: 30_000 });
    await page.locator(".tc-portal-shell--home").waitFor({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(800);
    const landingCount = await page.locator(".lp").count();
    if (landingCount > 0) throw new Error("signed-in visitor still sees the landing page");
    console.log(`[info] signed-in / -> ${new URL(page.url()).pathname}`);
    await shot(page, "09-authed-root-redirects-home");
    await context.close();
  }

  // 7) 移动端首屏
  {
    const { context, page } = await newPage(browser, { viewport: { width: 390, height: 844 } });
    await page.goto("/", { waitUntil: "domcontentloaded", timeout: 60_000 });
    await waitLandingReady(page);
    await shot(page, "10-landing-mobile-390x844");
    await context.close();
  }

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
