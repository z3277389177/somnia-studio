// CESH-122 实机截图：五步流水线看板、锁定/引用徽标、分镜关键帧条、空态主动作、分段切换器、
// 顶栏文字标签、Dock 文字标签/更多、空画布起步卡封面、非遮挡引导、章节画布首进视口。
// 前置：web dev server（默认 http://localhost:5275）已启动并代理到 hono-api；hono-api/.env 内有管理员账号。
// 用法：SHOT_DIR=/tmp/cesh122-shots node scripts/cesh122-ui-screenshots.mjs
//
// 数据说明：登录为真实管理员会话；章节元数据走真实后端；流水线截图用 page.route 注入样例画布
// （GET canvas-flow 返回夹具，PUT 一律拦截，不写库），只渲染真实前端。
import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "@playwright/test";

const WEB_BASE = process.env.WEB_BASE || "http://localhost:5275";
const SHOT_DIR = process.env.SHOT_DIR || "/tmp/cesh122-shots";
const PROJECT_ID = "7bcdca66-eef5-4241-9614-595c81b842cd";
const CHAPTER_ID = "41b045fe-575d-4064-a611-2af47d6002b3";
const EMPTY_FLOW_ID = "3141a37f-0b3d-4373-8293-c5d99183ab64";
const SEED_ID = `chapter-seed-${CHAPTER_ID}`;
const REVISION = 9001;

// 本机托管环境里已有的真实生成媒体（只读引用，不产生新请求以外的副作用）。
const MEDIA = "http://localhost:41000/assets/muse";
const IMG = {
  scene: `${MEDIA}/d14b14e380314b74bf917c0ea1cc13ca.webp`,
  dekan: `${MEDIA}/1f3ab381b9ca4342a27df794307aa390.webp`,
  teresa: `${MEDIA}/07e5669bf37e49daab1536d7336e299e.webp`,
  goblin: `${MEDIA}/63109990b9ae407ea8803da969976abe.webp`,
  apple: `${MEDIA}/c7d07599729842f48f79d1aea1eb4552.webp`,
  palette: `${MEDIA}/2413cdd489a947529b47ec539dc0c362.webp`,
  key11: `${WEB_BASE}/theme-assets/empty-storyboard-guide.webp`,
  key12: `${WEB_BASE}/theme-assets/skill-storyboard.webp`,
  key21: `${WEB_BASE}/theme-assets/empty-novel-to-film.webp`,
  key22: `${WEB_BASE}/theme-assets/skill-character.webp`,
  block1: `${WEB_BASE}/theme-assets/skill-screenplay.webp`,
};
const VIDEO = {
  clip: `${MEDIA}/7c409b6b48294152a9a73189d2289a6d.mp4`,
  final: "http://localhost:41000/assets/local/uploads/user/tapcanvas_admin/20261230/dea3618f-f732-4661-b3f4-4330464c32f9.mp4",
};

const SCRIPT_1 = [
  "【第一场：王国边境小镇古典杂货店内，秋季傍晚，橘红色夕阳从左侧店门斜照暖木柜台与整洁货架，德坎坐在柜台后。】",
  "镜头1：略显老旧的店门被推开，橘红夕阳随凉风涌入；银白色学生款制式军服、绀色长发的特蕾西娅跨进店内，柜台后的德坎仍慵懒靠着椅子，单手撑着下巴，另一只手托着红苹果盯看发呆。",
  "镜头2：特蕾西娅径直走到柜台前站定，伸手在桌面上敲了敲。",
  "镜头3：德坎眉头微皱抬起头，视线在特蕾西娅清澈如宝石的眼眸上多停留一瞬，随即放下撑着下巴的手坐正身子，换上营业式微笑。",
].join("\n");
const SCRIPT_2 = [
  "【第二场：柜台前，傍晚，暖木色夕阳】",
  "镜头1：特蕾西娅从军服口袋里取出一枚泛着微光的魔法卡牌，推到柜台中央。",
  "镜头2：德坎拿起卡牌对着夕阳细看，瞳孔里映出卡面的纹路。",
].join("\n");
const SCRIPT_3 = [
  "【第三场：杂货店门外，暮色】",
  "镜头1：两人一前一后走出店门，暮色里的小镇街道亮起零星灯火。",
  "镜头2：镜头缓缓拉远，杂货店的暖光在青灰色的暮色中缩成一点。",
].join("\n");

const image = (id, label, url, extra = {}) => ({
  id, type: "taskNode", position: { x: 0, y: 0 },
  data: { kind: "image", label, status: "success", imageUrl: url, imageResults: [{ url, title: label }], imagePrimaryIndex: 0, ...extra },
});
const asset = (id, label, url, referenceType, extra = {}) => image(id, label, url, {
  referenceType, productionLayer: "expansion", approvalStatus: "approved", characterAssetRole: referenceType === "character" ? "identity_anchor" : undefined, ...extra,
});
const clip = (id, index, seconds, script) => ({
  id, type: "taskNode", position: { x: 0, y: 0 },
  data: {
    kind: "video", label: `Clip ${index + 1}`, status: "success", progress: 100, videoUrl: VIDEO.clip, videoResults: [{ url: VIDEO.clip }], videoPrimaryIndex: 0,
    videoDurationSeconds: seconds, durationSeconds: seconds, workflowClipId: `clip-${index + 1}`, clipIndex: index, workflowSourcePrompt: script,
    productionLayer: "execution", creationStage: "video_plan",
    workflowReferenceBindings: [{ referenceType: "scene", nodeId: "scene", name: "王国边境小镇古典杂货店" }],
  },
});

/** 完整制作态：已锁定角色/场景、被多镜头引用、来自角色库、关键帧与站位图、成片。 */
function richFlow() {
  const nodes = [
    { id: SEED_ID, type: "taskNode", position: { x: 0, y: 0 }, data: {
      kind: "text", preset: "chapter-info", label: "001 这张卡定然有什么大病！", prompt: "“叮铃~叮铃~”随着一阵悦耳的铃响，略显老旧的店门被人推了开。",
      textResults: [{ text: "“叮铃~叮铃~”随着一阵悦耳的铃响，略显老旧的店门被人推了开。" }], productionLayer: "constraints" } },
    asset("scene", "王国边境小镇古典杂货店场景卡", IMG.scene, "scene"),
    asset("dekan", "德坎角色卡", IMG.dekan, "character"),
    asset("teresa", "特蕾西娅角色卡", IMG.teresa, "character", { source: "ai_character_library", characterLibraryCharacterId: "lib-teresa" }),
    asset("goblin", "悍匪哥布林", IMG.goblin, "character", { approvalStatus: "needs_confirmation", characterAssetRole: undefined }),
    asset("apple", "红苹果道具卡", IMG.apple, "prop"),
    image("key11", "镜头 1-1 关键帧", IMG.key11, { productionLayer: "keyframe", clipId: "clip-1", clipIndex: 0 }),
    image("key12", "镜头 1-2 关键帧", IMG.key12, { productionLayer: "keyframe", clipId: "clip-1", clipIndex: 0 }),
    image("block1", "第一场站位图", IMG.block1, { productionLayer: "blocking_diagram", clipId: "clip-1", clipIndex: 0 }),
    image("key21", "第二场关键帧 A", IMG.key21, { productionLayer: "keyframe", clipId: "clip-2", clipIndex: 1 }),
    image("key22", "第二场关键帧 B", IMG.key22, { productionLayer: "keyframe", clipId: "clip-2", clipIndex: 1 }),
    clip("clip-1", 0, 15, SCRIPT_1),
    clip("clip-2", 1, 10, SCRIPT_2),
    clip("clip-3", 2, 8, SCRIPT_3),
    { id: "final", type: "taskNode", position: { x: 0, y: 0 }, data: {
      kind: "videoCompose", label: "第一幕成片", status: "success", progress: 100, videoUrl: VIDEO.final, videoResults: [{ url: VIDEO.final, title: "合成视频" }], videoPrimaryIndex: 0 } },
  ];
  const edge = (source, target, targetHandle = "in-any") => ({ id: `e-${source}-${target}`, source, target, sourceHandle: "out-image", targetHandle, data: {} });
  const edges = [
    ...["scene", "dekan", "teresa", "apple"].flatMap((id) => [edge(id, "clip-1"), edge(id, "clip-2"), edge(id, "clip-3")]),
    edge("goblin", "clip-1"),
    edge("block1", "clip-1"), edge("key12", "clip-1", "in-first-frame"),
    edge("key22", "clip-2", "in-first-frame"),
    edge("clip-1", "final"), edge("clip-2", "final"), edge("clip-3", "final"),
    { id: `e-${SEED_ID}-clip-1`, source: SEED_ID, target: "clip-1", sourceHandle: "out-any", targetHandle: "in-any", data: {} },
  ];
  return { nodes, edges };
}

/** 只有正文：后续四步全空，用来截每一步的空态主动作。 */
function seedOnlyFlow() {
  return {
    nodes: [richFlow().nodes[0]],
    edges: [],
  };
}

async function readEnv(file) {
  const env = {};
  for (const line of (await fs.readFile(file, "utf8")).split("\n")) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (match) env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

async function shot(page, name) {
  // dev 模式的性能观察面板只在本机调试用，不进交付截图。
  await page.addStyleTag({ content: ".tc-canvas-dev-perf { display: none !important; }" }).catch(() => undefined);
  const file = path.join(SHOT_DIR, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`[shot] ${file}`);
}

async function newPage(browser, env) {
  // dev 模式注册的 PWA service worker 会接管 fetch，page.route 拦不到；截图时直接屏蔽。
  const context = await browser.newContext({ baseURL: WEB_BASE, viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const page = await context.newPage();
  const login = await page.request.post(`${WEB_BASE}/api/auth/login`, { data: { username: env.TAPCANVAS_ADMIN_USERNAME, password: env.TAPCANVAS_ADMIN_PASSWORD } });
  if (!login.ok()) throw new Error(`login failed: ${login.status()}`);
  const session = await (await page.request.get(`${WEB_BASE}/api/auth/session`)).json();
  await page.addInitScript(({ user }) => {
    document.cookie = "tap_session_present=1; Path=/; SameSite=Lax";
    window.localStorage.setItem("tap_user", JSON.stringify(user));
  }, { user: session.user });
  return { context, page };
}

async function injectChapterFlow(page, flow) {
  await page.route(`**/api/chapters/${CHAPTER_ID}/canvas-flow`, async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ chapterId: CHAPTER_ID, revision: REVISION, flow }) });
    }
    // 自动保存一律拦截：夹具画布不落库。
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ chapterId: CHAPTER_ID, revision: REVISION }) });
  });
}

const chapterUrl = `/projects/${PROJECT_ID}/chapters/${CHAPTER_ID}/canvas`;
const boardStep = (page, name) => page.getByRole("navigation", { name: "阶段进度" }).getByRole("button", { name: new RegExp(name) }).click();

async function openWorkbench(page) {
  await page.getByRole("button", { name: "流水线" }).click();
  await page.getByRole("region", { name: "创作流水线" }).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(900);
}

async function measureCanvasFill(page) {
  return page.evaluate(() => {
    const nodes = [...document.querySelectorAll(".react-flow__node")];
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const node of nodes) {
      const r = node.getBoundingClientRect();
      if (r.width === 0) continue;
      left = Math.min(left, r.left); top = Math.min(top, r.top); right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
    }
    const style = document.querySelector(".react-flow__viewport")?.getAttribute("style") || "";
    return {
      zoom: Number(/scale\(([^)]+)\)/.exec(style)?.[1] ?? NaN),
      widthRatio: (right - left) / window.innerWidth,
      heightRatio: (bottom - top) / window.innerHeight,
    };
  });
}

async function main() {
  await fs.mkdir(SHOT_DIR, { recursive: true });
  const env = await readEnv(new URL("../../hono-api/.env", import.meta.url));
  const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const executablePath = await fs.access(chromePath).then(() => chromePath).catch(() => undefined);
  const browser = await chromium.launch({ headless: true, executablePath, args: executablePath ? ["--no-sandbox", "--disable-gpu"] : undefined });

  // 1) 章节画布首进（真实章节）：顶栏文字标签与分组、画布｜流水线分段控件、Dock 文字标签、首进视口占比
  {
    const { context, page } = await newPage(browser, env);
    await page.goto(chapterUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(2500);
    const fill = await measureCanvasFill(page);
    console.log(`[measure] chapter canvas first entry: zoom=${fill.zoom.toFixed(3)} width=${(fill.widthRatio * 100).toFixed(1)}% height=${(fill.heightRatio * 100).toFixed(1)}%`);
    await shot(page, "01-chapter-canvas-first-entry");
    await page.locator(".floating-nav").getByRole("button", { name: "更多" }).click();
    await page.getByRole("menuitem", { name: "Agent 配置" }).waitFor({ timeout: 10_000 });
    await page.waitForTimeout(300);
    await shot(page, "02-dock-more-menu");
    await context.close();
  }

  // 2) 流水线看板（夹具）：第 2 步徽标 → 第 3 步关键帧条 → 第 4 步 → 第 5 步
  {
    const { context, page } = await newPage(browser, env);
    await injectChapterFlow(page, richFlow());
    await page.goto(chapterUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
    await openWorkbench(page);
    await boardStep(page, "角色与场景");
    await page.waitForTimeout(1200);
    await shot(page, "03-pipeline-assets-badges");
    await boardStep(page, "分镜设计");
    await page.waitForTimeout(1200);
    await shot(page, "04-pipeline-storyboard-keyframes");
    await boardStep(page, "视频片段");
    await page.waitForTimeout(1200);
    await shot(page, "05-pipeline-clips");
    await boardStep(page, "最终成片");
    await page.waitForTimeout(1200);
    await shot(page, "06-pipeline-delivery");
    await boardStep(page, "故事剧本");
    await page.waitForTimeout(600);
    await shot(page, "07-pipeline-script-reading");
    await context.close();
  }

  // 3) 每步空态主动作（只有正文的夹具）
  {
    const { context, page } = await newPage(browser, env);
    await injectChapterFlow(page, seedOnlyFlow());
    await page.goto(chapterUrl, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator(".react-flow__node").first().waitFor({ timeout: 30_000 });
    await openWorkbench(page);
    for (const [index, step] of [["08", "角色与场景"], ["09", "分镜设计"], ["10", "视频片段"], ["11", "最终成片"]]) {
      await boardStep(page, step);
      await page.waitForTimeout(500);
      await shot(page, `${index}-pipeline-empty-${step === "角色与场景" ? "assets" : step === "分镜设计" ? "storyboard" : step === "视频片段" ? "clips" : "delivery"}`);
    }
    await context.close();
  }

  // 4) 项目画布空态：起步卡封面 + 非遮挡引导（spotlight 不挡 Dock，可点「+」）
  {
    const { context, page } = await newPage(browser, env);
    await page.goto(`/studio?projectId=${PROJECT_ID}&ownerType=project&ownerId=${PROJECT_ID}&flowId=${EMPTY_FLOW_ID}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await page.locator(".canvas-empty-overlay__recipe-card").first().waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    const tour = page.locator(".feature-tour");
    if (await tour.count()) {
      await page.getByRole("button", { name: /跳过|Skip/ }).click();
      await page.waitForTimeout(300);
    }
    await shot(page, "12-project-canvas-starters");
    // 重新打开引导：清掉已读标记后刷新。
    await page.evaluate(() => { Object.keys(window.localStorage).filter((key) => key.startsWith("tapcanvas-feature-tour-seen")).forEach((key) => window.localStorage.removeItem(key)); });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator(".feature-tour").waitFor({ timeout: 30_000 });
    await page.waitForTimeout(600);
    await shot(page, "13-tour-step1-dock");
    await page.getByRole("button", { name: /下一个|Next/ }).click();
    await page.waitForTimeout(600);
    await shot(page, "14-tour-step2-add");
    // 非遮挡：引导进行中直接点「+」，添加面板照常打开。
    await page.locator('[data-tour="add-button"]').click();
    await page.waitForTimeout(700);
    await shot(page, "15-tour-add-panel-open");
    await context.close();
  }

  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
