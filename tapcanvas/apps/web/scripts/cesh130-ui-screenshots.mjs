// CESH-130 实机截图：视觉方向工作室（定妆板 / 视觉方向对比 / 锁定面板）。
// 前置：web dev server（默认 http://localhost:5285）已启动。
// 用法：node scripts/cesh130-ui-screenshots.mjs   （输出目录 SHOT_DIR，默认 /tmp/cesh130-shots）
//
// 登录态与样例数据说明：Web 端会话是 HttpOnly cookie，脚本环境拿不到真实登录态；
// 因此用 page.route 注入 /auth/session、项目/画布/素材/预设等样例响应，只渲染真实前端、不写库。
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const WEB_BASE = process.env.WEB_BASE || "http://localhost:5285";
const SHOT_DIR = process.env.SHOT_DIR || "/tmp/cesh130-shots";
const PROBE = process.env.PROBE === "1";

const SAMPLE_USER = { sub: "cesh130-shots", login: "cesh130_shots", name: "CESH-130 截图", role: "admin", guest: false };
const PROJECT = { id: "prj-130", name: "雨夜客栈", owner: "u-1", ownerName: "困困熊", isPublic: false, teamId: null, projectKind: "creative", createdAt: "2026-12-28T08:00:00.000Z", updatedAt: "2026-12-30T12:00:00.000Z" };

const img = (id, w = 600, h = 800) => `https://picsum.photos/id/${id}/${w}/${h}`;

const IDENTITY_BOARD_SPEC = {
  layout: "identity_board_four_view",
  faceViews: ["front", "profile"],
  fullBodyViews: ["front", "back"],
  crossViewConsistency: true,
  referenceRoleIsolation: true,
  neutralReferenceBackground: true,
  readableTextVisible: true,
  brandingVisible: false,
  neutralBaseState: true,
  canonicalNameVisible: false,
  ipSafeOriginal: true,
};

function asset(id, kind, name, data, updatedAt = "2026-12-30T09:00:00.000Z") {
  return {
    id, projectId: PROJECT.id, teamId: null, folderId: null, scope: "project", kind, name,
    favorite: false, currentVersion: 2,
    latestVersion: { id: `${id}-v2`, assetId: id, projectId: PROJECT.id, version: 2, data, note: null, createdAt: updatedAt },
    createdAt: "2026-12-28T08:00:00.000Z", updatedAt,
  };
}

const SAMPLE_ASSETS = [
  asset("anchor-shen", "character", "沈青", {
    imageUrl: img(1027), characterAssetRole: "identity_anchor", roleName: "沈青", approvalStatus: "approved",
    identityAnchors: ["银色发簪，左眉一道浅疤", "青色劲装，袖口缠布", "身形高挑修长，惯用右手"],
    prohibitedDrift: ["不得改变发色与发型长度", "不得增加纹身、饰品或现代物件"],
    identityBoardSpec: IDENTITY_BOARD_SPEC, characterProfileVersion: "cp-3",
  }),
  asset("variant-shen-rain", "character", "沈青", {
    imageUrl: img(65), characterAssetRole: "state_variant", roleName: "沈青", approvalStatus: "approved",
    stateKey: "rain", stateDescription: "雨夜湿发，外披蓑衣", identityAnchors: ["银色发簪，左眉一道浅疤"], prohibitedDrift: ["不得改变发色与发型长度"],
  }),
  asset("variant-shen-court", "character", "沈青", {
    imageUrl: img(64), characterAssetRole: "state_variant", roleName: "沈青", approvalStatus: "needs_confirmation",
    stateKey: "court", stateDescription: "宫廷夜宴，绛紫礼裙", identityAnchors: ["银色发簪"], prohibitedDrift: [],
  }),
  asset("pose-shen-side", "pose", "沈青 侧身回眸", { imageUrl: img(91), roleName: "沈青", approvalStatus: "approved" }),
  asset("ensemble-inn", "ensemble", "客栈大堂群像", { imageUrl: img(1011, 800, 500), characterRoleNames: ["沈青", "李长安"] }),
  asset("voice-shen", "voice", "沈青 声音锚", { voiceCharacter: "低沉冷静女声", characterAssetRole: "voice", roleName: "沈青", voiceId: "voice-shen-1" }),
  asset("anchor-li", "character", "李长安", {
    imageUrl: img(1005), characterAssetRole: "identity_anchor", roleName: "李长安", approvalStatus: "approved",
    identityAnchors: ["左手旧伤，常戴黑色皮手套", "32 岁，短寸，下颌线硬朗"], prohibitedDrift: ["不得摘除左手手套"], identityBoardSpec: IDENTITY_BOARD_SPEC,
  }),
  asset("style-film", "style", "低饱和胶片", { imageUrl: img(1016, 800, 500), prompt: "低饱和胶片颗粒，柔和侧光，青灰影调" }),
  asset("style-ink", "style", "水墨淡彩", { imageUrl: img(1035, 800, 500), prompt: "低饱和水墨质感，宣纸颗粒，留白构图" }),
  asset("scene-inn", "scene", "客栈大堂", { imageUrl: img(1015, 800, 500) }),
];

const SAMPLE_PRESETS = [
  { id: "preset-neon", title: "霓虹夜景", type: "image", prompt: "高对比霓虹光，湿润反射，蓝紫与琥珀对撞", referenceImageUrl: img(1043, 800, 500), scope: "base", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" },
  { id: "preset-oil", title: "古典油画", type: "image", prompt: "伦勃朗光，厚涂笔触，暖褐调", referenceImageUrl: img(1039, 800, 500), scope: "base", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" },
];

const CANVAS_NODES = [
  { id: "shot-1", type: "taskNode", position: { x: 120, y: 80 }, data: { kind: "image", status: "success", imageUrl: img(1018, 800, 500), imageResults: [{ url: img(1018, 800, 500) }], label: "镜头 01 · 客栈雨夜" } },
];

const FLOW = {
  id: "flow-130", name: "主画布", ownerType: "project", ownerId: PROJECT.id,
  data: { nodes: CANVAS_NODES, edges: [], viewport: { x: 0, y: 0, zoom: 0.8 } },
  createdAt: "2026-12-28T08:00:00.000Z", updatedAt: "2026-12-30T12:00:00.000Z", canvasRevision: 1,
};

const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

// 已知接口的样例响应；未命中的接口在 PROBE 模式下打印出来便于补齐。
async function mockApi(route) {
  const request = route.request();
  const url = new URL(request.url());
  const p = url.pathname.replace(/^\/api/, "");
  const m = request.method();
  if (PROBE && m !== "GET") console.log(`[probe] ${m} ${p}`);
  if (p === "/auth/session") return json(route, { authenticated: true, user: SAMPLE_USER });
  if (p === "/auth/refresh") return route.fulfill({ status: 401, body: "" });
  if (p === "/auth/generation-preferences") return json(route, {});
  if (p === "/projects") return json(route, [PROJECT]);
  if (p === "/flows" && m === "GET") return json(route, [FLOW]);
  if (p === "/teams/me") return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
  if (p === "/tasks/inbox") return json(route, { items: [], unreadCount: 0, nextCursor: null });
  if (p === "/account/overview") return json(route, {
    profile: { id: SAMPLE_USER.sub, login: SAMPLE_USER.login, name: SAMPLE_USER.name, avatarUrl: null, bio: null, email: null, phone: null, guest: false, createdAt: "2026-12-01T00:00:00.000Z" },
    credits: { balance: 1280, frozen: 0 }, unreadCount: 0,
    membership: { enabled: true, configured: true, current: null, plans: [] },
    guestRestricted: false, checkIn: null,
  });
  if (p === "/memory/search") return json(route, { items: [] });
  if (p === "/assets") return json(route, []);
  if (p === "/stats/ping") return json(route, { ok: true });
  if (p === "/materials/assets") return json(route, SAMPLE_ASSETS);
  if (p === "/materials/project-look-bible") return json(route, { active: { assetId: "lb-1", assetName: "项目视觉圣经｜雨夜青灰｜V2", revision: 2, name: "雨夜青灰", summary: "低饱和青灰影调，克制的琥珀高光。", sectionCount: 6, activatedAt: "2026-12-30T10:00:00.000Z", sourceNodeId: "n-lb", sourceFlowId: null, sourceChapterId: null } });
  if (p === "/materials/canvas-index/style-images") return json(route, { styleImages: [], styleLock: null });
  if (p === "/materials/canvas-index/cinematic-camera") return json(route, null);
  if (/^\/projects\/[^/]+\/chapters$/.test(p)) return json(route, { items: [] });
  if (p === "/ai/node-presets") return json(route, url.searchParams.get("scope") === "user" ? [] : SAMPLE_PRESETS);
  if (p === "/muse-models" || p.startsWith("/muse-models")) return json(route, []);
  if (PROBE && m === "GET") console.log(`[probe] GET ${p}${url.search}`);
  return route.fulfill({ status: 404, contentType: "application/json", body: "{}" });
}

async function shot(page, name, locator) {
  const file = path.join(SHOT_DIR, `${name}.png`);
  if (locator) await locator.screenshot({ path: file });
  else await page.screenshot({ path: file, fullPage: false });
  console.log(`[shot] ${file}`);
}

async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
  await page.waitForTimeout(900);
}

// ManagedImage 走视口可见性 + 许可调度 + 解码队列，需等工作室内的图片真正解码完成再截图。
async function settleImages(page) {
  await page.waitForFunction(() => {
    const images = Array.from(document.querySelectorAll(".vds .tc-managed-image-wrap img"));
    return images.length > 0 && images.every((img) => img.complete && img.naturalWidth > 0);
  }, null, { timeout: 30_000 }).catch(() => console.log("[warn] studio images not fully decoded before timeout"));
  await page.waitForTimeout(1200);
}

const groupTab = (studio, label) => studio.locator(".vds-casting__groups label").filter({ hasText: label });

async function main() {
  await fs.mkdir(SHOT_DIR, { recursive: true });
  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const executablePath = await fs.access(chromePath).then(() => chromePath).catch(() => undefined);
  const browser = await chromium.launch({ headless: true, executablePath, args: executablePath ? ["--no-sandbox", "--disable-gpu"] : undefined });
  const context = await browser.newContext({ baseURL: WEB_BASE, viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const page = await context.newPage();
  await page.addInitScript(({ user, sub }) => {
    document.cookie = "tap_session_present=1; Path=/; SameSite=Lax";
    window.localStorage.setItem("tap_user", JSON.stringify(user));
    // 已看过新手引导，避免引导遮罩拦截底部工具栏点击。
    window.localStorage.setItem(`tapcanvas-feature-tour-seen:v2:${sub}`, "1");
  }, { user: SAMPLE_USER, sub: SAMPLE_USER.sub });
  await page.route((url) => url.pathname.startsWith("/api/"), mockApi);
  await page.goto(`/studio?projectId=${PROJECT.id}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.getByRole("button", { name: "视觉方向" }).waitFor({ timeout: 60_000 });
  await settle(page);
  await shot(page, "00-canvas-with-studio-entry");

  await page.getByRole("button", { name: "视觉方向" }).click();
  const studio = page.getByTestId("visual-direction-studio");
  await studio.waitFor({ timeout: 30_000 });
  await settle(page);
  await settleImages(page);

  // 1) 定妆板：默认身份锚（四视图合同 / 身份锚点 / 禁止漂移）
  await shot(page, "01-casting-board-default-anchor", studio);
  // 2) 变装
  await groupTab(studio, "变装").click();
  await studio.getByText("雨夜湿发，外披蓑衣").waitFor({ timeout: 10_000 }).catch(() => {});
  await settle(page);
  await settleImages(page);
  await shot(page, "02-casting-board-costume-variants", studio);
  // 3) 神态 / 姿态
  await groupTab(studio, "神态").click();
  await settle(page);
  await settleImages(page);
  await shot(page, "03-casting-board-pose", studio);
  // 4) 群像（群像素材没有 roleName，按资产名独立成板）
  await studio.getByRole("listbox", { name: "角色" }).getByRole("option", { name: /客栈大堂群像/ }).click();
  await groupTab(studio, "群像").click();
  await settle(page);
  await settleImages(page);
  await shot(page, "04-casting-board-ensemble", studio);
  // 5) 切换角色
  await studio.getByRole("listbox", { name: "角色" }).getByRole("option", { name: /李长安/ }).click();
  await studio.getByText("不得摘除左手手套").waitFor({ timeout: 10_000 });
  await settle(page);
  await settleImages(page);
  await shot(page, "05-casting-board-second-character", studio);

  // 6) 视觉方向对比：以沈青为身份锚，候选来源 = 画布出图 / 项目风格 / 风格预设
  await studio.getByRole("listbox", { name: "角色" }).getByRole("option", { name: /沈青/ }).click();
  await studio.locator(".vds__view-switch label").filter({ hasText: "视觉方向" }).click();
  const tray = studio.getByRole("group", { name: "视觉方向候选" });
  await tray.getByRole("button").first().waitFor({ timeout: 20_000 });
  await settle(page);
  await settleImages(page);
  await shot(page, "06-direction-compare-empty", studio);
  const candidates = tray.getByRole("button");
  await candidates.nth(0).click();
  await candidates.nth(1).click();
  await candidates.nth(2).click();
  await candidates.nth(3).click();
  await settle(page);
  await settleImages(page);
  await shot(page, "07-direction-compare-four-candidates", studio);
  // 8) 聚焦第二个方案并切到「视觉圣经」锁定目标
  await studio.getByRole("button", { name: /^方案 2：/ }).click();
  await studio.locator(".vds-lock__target label").filter({ hasText: "视觉圣经" }).click();
  await settle(page);
  await shot(page, "08-direction-lock-panel", studio);
  await page.screenshot({ path: path.join(SHOT_DIR, "09-direction-compare-in-canvas.png") });
  console.log(`[shot] ${path.join(SHOT_DIR, "09-direction-compare-in-canvas.png")}`);
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
