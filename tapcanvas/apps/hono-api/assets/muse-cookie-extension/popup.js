/* Somnia Muse Cookie 导入 —— 读取 muse.ai 的 Cookie（含 HttpOnly），复制或导入 Somnia 管理端。
 *
 * 关键点：用 chrome.cookies 而不是 document.cookie。
 * muse.ai 的会话 cookie（hatch_sess / hatch_vml）带 httpOnly，网页 JS 读不到，
 * 只有浏览器扩展的 cookies 接口能拿到。hatch_gw 是可重新签发的路由缓存，不作为必需项。
 *
 * 本文件分三段：纯逻辑（无 DOM / chrome 依赖，供 hono-api 单测以 CommonJS 加载）、
 * Cookie 读取、界面绑定（仅浏览器环境执行）。
 */

const CONNECT_CODE_PREFIX = "somnia-ext:";
const ESSENTIAL = ["hatch_sess"];
const MUSE_COOKIE_URL = "https://muse.ai/api/session";

/* ================= 纯逻辑 ================= */

function base64UrlToBytes(segment) {
  if (!/^[A-Za-z0-9_-]*$/.test(segment)) throw new Error("bad_base64url");
  let base64 = segment.replace(/-/g, "+").replace(/_/g, "/");
  const pad = base64.length % 4;
  if (pad === 1) throw new Error("bad_base64url");
  const binary = atob(base64 + (pad ? "=".repeat(4 - pad) : ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch (e) {
    return false;
  }
}

/** 解析管理端生成的 `somnia-ext:<base64url(JSON)>` 连接码，返回 { importUrl, token, expiresAt }。 */
function parseConnectCode(input) {
  const s = String(input || "").trim();
  if (!s.startsWith(CONNECT_CODE_PREFIX)) {
    throw new Error("连接码格式不对：应以 " + CONNECT_CODE_PREFIX + " 开头");
  }
  const payload = s.slice(CONNECT_CODE_PREFIX.length).trim();
  let obj;
  try {
    obj = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload)));
  } catch (e) {
    throw new Error("连接码无法解析：内容不是合法的一键连接码");
  }
  const importUrl = typeof obj.importUrl === "string" ? obj.importUrl.trim() : "";
  const token = typeof obj.token === "string" ? obj.token.trim() : "";
  if (!isHttpUrl(importUrl)) throw new Error("连接码里的导入地址无效");
  if (!token) throw new Error("连接码里缺少令牌");
  return { importUrl, token, expiresAt: typeof obj.expiresAt === "string" ? obj.expiresAt : null };
}

/** 连接码优先；没有连接码时使用手填的导入地址与令牌。 */
function resolveImportTarget({ connectCode, manualUrl, manualToken }) {
  if (String(connectCode || "").trim()) return parseConnectCode(connectCode);
  const importUrl = String(manualUrl || "").trim();
  const token = String(manualToken || "").trim();
  if (!importUrl) throw new Error("请粘贴一键连接码，或展开手动填写导入地址与令牌");
  if (!isHttpUrl(importUrl)) throw new Error("导入地址无效：需以 http:// 或 https:// 开头");
  if (!token) throw new Error("请粘贴一键连接码，或填写令牌");
  return { importUrl, token, expiresAt: null };
}

/** 把 chrome.cookies 返回的列表拼成 `name=value; ...`；同名保留第一条（Chrome 按最长路径、最早创建排序）。 */
function toCookieHeader(cookieList) {
  const seen = new Set();
  const parts = [];
  for (const c of cookieList || []) {
    if (!c || typeof c.name !== "string" || !c.name || seen.has(c.name)) continue;
    seen.add(c.name);
    parts.push(`${c.name}=${typeof c.value === "string" ? c.value : ""}`);
  }
  return parts.join("; ");
}

/** 列出缺失的核心 Cookie；兼容 `__Host-` 前缀写法。 */
function missingEssential(cookieList, essential) {
  const list = Array.isArray(cookieList) ? cookieList : [];
  return (essential || ESSENTIAL).filter((name) => !list.some(
    (c) => c && (c.name === name || c.name === `__Host-${name}`) && typeof c.value === "string" && c.value,
  ));
}

function formatExpires(seconds) {
  return typeof seconds === "number" && Number.isFinite(seconds)
    ? new Date(seconds * 1000).toLocaleString()
    : "未知";
}

/* ================= Cookie 读取 ================= */

async function grabCookies() {
  // 扩展与无痕窗口共用进程但各有 Cookie 存储区：按当前活动标签页显式选区，不猜测也不回退。
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const stores = await chrome.cookies.getAllCookieStores();
  const store = tab && stores.find((s) => s.tabIds.includes(tab.id));
  if (!store) {
    throw new Error("无法确认当前窗口的 Cookie 存储区。请在已登录 Muse 的窗口中打开扩展；"
      + "无痕窗口需先在扩展详情中开启「允许在无痕模式下运行」。");
  }
  const all = await chrome.cookies.getAll({ url: MUSE_COOKIE_URL, storeId: store.id });
  const expires = Object.create(null);
  for (const c of all) {
    if (c.expirationDate && !(c.name in expires)) expires[c.name] = Math.floor(c.expirationDate);
  }
  return { cookies: all, expires, incognito: Boolean(tab && tab.incognito) };
}

/* ================= 界面绑定（仅浏览器环境） ================= */

if (typeof document !== "undefined") {
  const $ = (id) => document.getElementById(id);
  const STORE = "somnia_muse_ext_cfg";

  function log(text, cls) {
    const el = $("log");
    el.className = cls ? `show ${cls}` : "show";
    el.textContent = text;
  }

  async function loadCfg() {
    try {
      const saved = await chrome.storage.local.get(STORE);
      if (saved[STORE] && saved[STORE].label) $("label").value = saved[STORE].label;
    } catch (e) { /* 读取失败不影响使用 */ }
  }

  async function saveCfg() {
    try {
      await chrome.storage.local.set({ [STORE]: { label: $("label").value.trim() } });
    } catch (e) { /* 忽略 */ }
  }

  /** 读取并校验 Cookie；没有可用登录态时直接在界面提示并返回 null。 */
  async function ensureCookies() {
    const { cookies, expires, incognito } = await grabCookies();
    if (!cookies.length) {
      log("没读到 muse.ai 的 Cookie。\n请先在这个浏览器里打开并登录 https://muse.ai/ ，再回来点一次。", "bad");
      return null;
    }
    const missing = missingEssential(cookies);
    if (missing.length) {
      log(`读到 ${cookies.length} 条 Cookie，但缺核心项：${missing.join("、")}\n`
        + "未读到登录会话，请确认当前浏览器的登录状态（能看到聊天界面）和扩展权限。", "warn");
      return null;
    }
    return { cookies, expires, incognito };
  }

  async function runCopy() {
    $("copy").disabled = true;
    log("正在读取 muse.ai 的 Cookie…");
    try {
      const result = await ensureCookies();
      if (!result) return;
      await navigator.clipboard.writeText(toCookieHeader(result.cookies));
      log(`✓ 已复制 ${result.cookies.length} 条 Cookie 到剪贴板\n`
        + `来源：当前${result.incognito ? "无痕/InPrivate" : "普通"}窗口。`
        + "到管理端「导入账号」弹窗粘贴到 Cookie Header 即可。", "ok");
    } catch (e) {
      log(`出错了：${e && e.message ? e.message : String(e)}`, "bad");
    } finally {
      $("copy").disabled = false;
    }
  }

  async function runImport() {
    let target;
    try {
      target = resolveImportTarget({
        connectCode: $("connect").value,
        manualUrl: $("importUrl").value,
        manualToken: $("token").value,
      });
    } catch (e) {
      return log(e.message, "bad");
    }
    const label = $("label").value.trim();

    $("go").disabled = true;
    log("正在读取 muse.ai 的 Cookie…");
    try {
      const result = await ensureCookies();
      if (!result) return;
      log(`读到 ${result.cookies.length} 条 Cookie，正在导入到 ${target.importUrl} …`);

      const r = await fetch(target.importUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${target.token}` },
        body: JSON.stringify({
          ...(label ? { label } : {}),
          cookies: Object.fromEntries(result.cookies.map((c) => [c.name, c.value])),
          expires: result.expires,
        }),
      });
      const text = await r.text();
      let data;
      try { data = JSON.parse(text); } catch (e) { data = {}; }
      const detail = typeof data.error === "string" ? data.error
        : typeof data.message === "string" ? data.message : text.slice(0, 300);

      if (r.status === 401) {
        return log("连接码已过期或无效（管理端返回 401）。\n请到管理端「扩展导入」弹窗重新生成一键连接码。", "bad");
      }
      if (r.status === 403) {
        return log("管理端拒绝了导入（403）：签发连接码的管理员已失效，或当前来源未被允许。\n请重新登录管理端后再生成连接码。", "bad");
      }
      if (!r.ok) return log(`导入失败：HTTP ${r.status}\n${detail}`, "bad");

      await saveCfg();
      const a = (data.added && data.added[0]) || {};
      log(`✓ 导入成功\n账号标签：${a.label || label || "(自动)"}\n账号 ID：${a.id || "?"}\n`
        + `Cookie 条数：${a.cookie_count || result.cookies.length}\n`
        + `有效期到：${formatExpires(a.expires_at)}\n`
        + `Cookie 来源：当前${result.incognito ? "无痕/InPrivate" : "普通"}窗口。导入仅保存登录态，请到管理端测活。`
        + (data.warning ? `\n注意：${data.warning}` : ""), "ok");
    } catch (e) {
      log(`出错了：${e && e.message ? e.message : String(e)}\n\n常见原因：\n`
        + "· 管理端没启动，或导入地址不对\n"
        + "· 连接码已过期（15 分钟有效）\n"
        + "· 浏览器拦截了跨域请求", "bad");
    } finally {
      $("go").disabled = false;
    }
  }

  $("manualToggle").addEventListener("click", (e) => {
    e.preventDefault();
    $("manual").classList.toggle("show");
  });
  $("copy").addEventListener("click", runCopy);
  $("go").addEventListener("click", runImport);
  loadCfg();
}

/* 供 hono-api 单测以 CommonJS 加载纯逻辑；浏览器里没有 module 对象，这段不生效。 */
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    CONNECT_CODE_PREFIX,
    ESSENTIAL,
    parseConnectCode,
    resolveImportTarget,
    toCookieHeader,
    missingEssential,
    formatExpires,
  };
}
