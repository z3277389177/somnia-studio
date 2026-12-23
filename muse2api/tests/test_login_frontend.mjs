/**
 * Run: node tests/test_login_frontend.mjs
 *
 * Static/contract checks for the standalone login page and admin session UI:
 * - standalone build directives, required DOM ids, no admin data scripts
 * - no hard-coded hosts / GitHub links on the login page
 * - BASE meta + outer()-based admin links, legacy keyBox/authBanner removed
 * - i18n: null-safe #langSel, all login/help keys covered in EN, code blocks translated
 * No external dependencies.
 */
import { readFileSync, existsSync } from "node:fs";
import assert from "node:assert";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

const loginHtml = read("web/login.html");
const loginJs = read("web/js/login.js");
const loginCss = read("web/styles/login.css");
const adminHtml = read("admin.html");
const adminJs = read("web/js/core.js") + "\n" + read("web/js/updater.js");
const i18nSrc = read("web/js/i18n.js");

const run = (name, fn) => {
  fn();
  console.log("PASS", name);
};
const hasHan = (s) => /[㐀-鿿]/.test(s);

run("login.html is a standalone page with only base/login css and i18n/login js", () => {
  assert.match(loginHtml, /<meta name="muse2api-base" content="__MUSE2API_BASE__">/);
  assert.match(loginHtml, /<!-- @style styles\/base\.css -->/);
  assert.match(loginHtml, /<!-- @style styles\/login\.css -->/);
  assert.match(loginHtml, /<!-- @script js\/i18n\.js -->/);
  assert.match(loginHtml, /<!-- @script js\/login\.js -->/);
  for (const forbidden of ["js/core.js", "js/pool.js", "js/updater.js", "admin.html"]) {
    assert.ok(!loginHtml.includes(forbidden), "login.html must not reference " + forbidden);
  }
  assert.ok(existsSync(join(root, "web/styles/login.css")));
});

run("login.html exposes the required DOM ids and states", () => {
  const ids = [
    "loginPage", "loginMain", "loginCard", "loginForm", "adminPassword", "togglePassword",
    "loginSubmit", "loginSubmitSpinner", "loginSubmitLabel", "loginError", "loginErrorText",
    "loginErrorIcon", "loginNotice", "loginNoticeText", "loginNoticeIcon", "loginNext",
    "loginPasswordLabel", "loginHint", "loginSecurityNote", "loginRedirect", "loginRedirectLink",
    "loginLangBtn", "loginLangLabel", "loginHelp", "helpToggle", "helpPanel", "helpContent",
    "helpAdminPassword", "helpApiKey", "helpDeployDocker", "helpDeploySource", "helpDeployWindows",
    "helpWarning", "helpWarningText",
  ];
  for (const id of ids) assert.ok(loginHtml.includes(`id="${id}"`), "missing id=" + id);
  assert.match(loginHtml, /id="loginPage" data-state="initial"/);
  assert.match(loginHtml, /id="adminPassword"[^>]*autocomplete="current-password"/);
  assert.match(loginHtml, /aria-describedby="loginHint loginError"/);
  assert.match(loginHtml, /id="togglePassword"/);
  assert.match(loginHtml, /id="loginError" role="alert" aria-live="assertive" hidden/);
  assert.match(loginHtml, /id="loginNotice" role="status" aria-live="polite" hidden/);
  assert.match(loginHtml, /id="loginNext" name="next" value=""/);
});

run("login page has no GitHub links, external hosts or admin data rendering", () => {
  assert.ok(!/github/i.test(loginHtml + loginJs + loginCss), "login assets must not link GitHub");
  assert.ok(!/localhost:18610|127\.0\.0\.1|https?:\/\//i.test(loginHtml), "login.html must not hard-code hosts");
  assert.ok(!/localStorage\.getItem\(['"]muse2api_key|localStorage\.setItem\(['"]muse2api_key/.test(loginJs));
  assert.match(loginJs, /searchParams\.has\('key'\)/);
  assert.match(loginJs, /history\.replaceState/);
});

run("login.css defines responsive rules and reduced-motion fallback", () => {
  for (const w of ["1023px", "767px", "480px"]) assert.ok(loginCss.includes(`max-width:${w}`), "missing breakpoint " + w);
  assert.match(loginCss, /prefers-reduced-motion/);
  assert.ok(!/\.keybox/.test(loginCss));
});

run("admin build contains session UI and removed legacy keyBox/authBanner", () => {
  assert.match(adminHtml, /<meta name="muse2api-base" content="__MUSE2API_BASE__">/);
  assert.ok(adminHtml.includes('id="sessionBox"'));
  assert.ok(adminHtml.includes('id="sessionLabel"'));
  assert.ok(adminHtml.includes('id="logoutBtn"'));
  assert.ok(adminHtml.includes('id="logoutLabel"'));
  assert.ok(!adminHtml.includes('id="keyBox"'));
  assert.ok(!adminHtml.includes('id="authBanner"'));
  assert.ok(!/localStorage\.setItem\(['"]muse2api_key/.test(adminHtml));
  assert.ok(!adminHtml.includes("async function setAuth("));
  assert.match(adminHtml, /data-base-href="\/admin\/extension"/);
  assert.match(adminHtml, /data-base-href="\/admin\/cookie-helper\?download=1"/);
  assert.match(adminHtml, /data-base-href="\/admin\/cookie-helper"/);
  assert.match(adminJs, /async function loadSession\(/);
  assert.match(adminJs, /function handleUnauthorized\(/);
  assert.match(adminJs, /async function doLogout\(/);
  assert.match(adminJs, /addEventListener\('pageshow'/);
  assert.ok(!/Authorization['"]?\s*[:=]/.test(adminJs.replace(/\/\*[\s\S]*?\*\//g, "")), "admin frontend must not build Authorization headers");
});

run("admin password reset hint is present in settings partial and base links prefixed", () => {
  const settings = read("web/partials/tab-settings.html");
  assert.ok(settings.includes('data-i18n="admin-password-reset-hint"'));
  const cookie = read("web/partials/tab-cookie.html");
  assert.ok(cookie.includes('href="/admin/extension" data-base-href="/admin/extension"'));
});

run("i18n.js loads without #langSel and translates login title in EN", () => {
  const titleCalls = [];
  const doc = {
    documentElement: { lang: "zh-CN" },
    title: "muse2api · 管理后台登录",
    body: null,
    getElementById: () => null, // login page has no #langSel; i18n.js must tolerate null
  };
  const ctx = {
    document: doc,
    navigator: { language: "en-US" },
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { reload: () => {} },
    MutationObserver: class { observe() {} },
    window: { alert() {}, confirm() {}, prompt() {} },
    console,
    setTimeout,
    setInterval,
  };
  vm.createContext(ctx);
  vm.runInContext(i18nSrc + "\n;this.__i18n={t,I18N_EN,I18N_EN_HTML,LANG,hasOwn};", ctx);
  const { t, I18N_EN_HTML, LANG } = ctx.__i18n;
  assert.strictEqual(LANG, "en");
  assert.strictEqual(doc.documentElement.lang, "en");
  assert.strictEqual(doc.title, "muse2api · Admin sign-in");
  assert.strictEqual(ctx.__i18n.t("登录管理后台"), "Sign in to Admin");

  // Every static and dynamically generated data-i18n key must have an EN HTML block.
  const keys = new Set();
  for (const m of loginHtml.matchAll(/data-i18n="([^"]+)"/g)) if (!m[1].includes("'")) keys.add(m[1]);
  for (const c of ["admin", "apikey"]) {
    keys.add(`login-help-${c}-intro`);
    keys.add(`login-help-${c}-warning`);
    for (const d of ["docker", "source", "windows"]) {
      for (const p of ["source", "view", "reset"]) keys.add(`login-help-${c}-${d}-${p}`);
    }
  }
  const missing = [...keys].filter((k) => !I18N_EN_HTML[k]);
  assert.deepStrictEqual(missing, [], "missing I18N_EN_HTML keys: " + missing.join(", "));
  assert.ok(I18N_EN_HTML["extension-upgrade-notice"].includes('data-base-href="/admin/extension"'));

  // Required visible copy must have an English translation.
  const copy = [
    "登录管理后台", "输入管理员密码以继续", "管理员密码", "请输入部署时生成的管理员密码（不是 /v1 API Key）。",
    "请输入管理员密码", "显示密码", "隐藏密码", "登录", "正在登录…",
    "不要把密码或密钥写进 URL、截图或 Issue；生产环境请通过受信任的 HTTPS 地址访问。",
    "如何获取密码？", "两类凭据 × 三种部署方式", "① 凭据类型", "② 部署方式",
    "凭据类型 / Credential type", "部署方式 / Deployment",
    "管理员密码", "登录后台", "/v1 接口调用", "源码 · systemd", "Windows 裸机",
    "初始来源", "查看位置", "重置方式", "复制", "已复制",
    "管理员密码错误，请检查后重试", "请求格式不支持", "尝试过于频繁，请稍后再试",
    "无法连接服务，请检查网络后重试", "服务暂时不可用，请稍后重试",
    "请求来源校验失败", "登录已失效，请重新登录", "已退出登录",
    "已登录", "退出登录", "正在退出…", "未登录或凭据无效", "登录状态已失效，请重新登录",
    "（登录后这里会生成完整命令）", "已登录，正在进入后台…", "正在跳转到目标页面，无需重复登录。",
    "如未自动跳转，请点击这里进入后台", "切换为英文", "切换为中文",
    "管理员密码用于登录本后台，不在此处展示或修改；如需查看或重置，请在服务器本地按登录页「如何获取密码？」说明操作。",
  ];
  for (const zh of copy) {
    const en = t(zh);
    assert.notStrictEqual(en, zh, "no EN mapping for: " + zh);
    assert.ok(!hasHan(en), "EN mapping still contains Han for: " + zh + " -> " + en);
  }

  // Code blocks containing Chinese comments must be translated too.
  for (const m of loginJs.matchAll(/code: `([\s\S]*?)`/g)) {
    const zhCode = vm.runInNewContext("`" + m[1] + "`");
    if (!hasHan(zhCode)) continue;
    const enCode = t(zhCode);
    assert.notStrictEqual(enCode, zhCode, "no EN mapping for code block");
    assert.ok(!hasHan(enCode), "EN code block still contains Han");
  }
  assert.ok(!hasHan(t("管理员密码")));
});

console.log("ALL PASS");
