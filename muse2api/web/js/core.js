/* ================= 基础 ================= */
const $ = id => document.getElementById(id);

/* 对外路径前缀 BASE：后端注入 <meta name="muse2api-base">；未注入时回退 "" */
const BASE = (() => {
  const meta = document.querySelector('meta[name="muse2api-base"]');
  let raw = meta ? (meta.getAttribute('content') || '') : '';
  if (!raw || raw === '__MUSE2API_BASE__') return '';
  raw = raw.trim();
  if (!raw) return '';
  if (raw.charAt(0) !== '/') raw = '/' + raw;
  return raw.replace(/\/+$/, '');
})();
function outer(path){ return BASE + path; }
function tr(s){ return typeof t === 'function' ? t(s) : s; }

/* 旧本地存储与 URL ?key= 清理：不作为登录态、不迁移、不提示（TD-07） */
(function cleanupLegacyKey(){
  try { localStorage.removeItem('muse2api_key'); } catch (e) {}
  try {
    const u = new URL(location.href);
    if (u.searchParams.has('key')) {
      u.searchParams.delete('key');
      history.replaceState(null, '', u.pathname + u.search + u.hash);
    }
  } catch (e) {}
})();

/* 登录态 / CSRF（Cookie 会话；前端不保存 API Key，也不发送 Authorization） */
let csrfToken = '';
let authOK = null;
let sessionVia = null;
let unauthorizedRedirected = false;
let loggingOut = false;

if ($('dBase')) $('dBase').textContent = location.origin + outer('/v1');

/* 带 BASE 前缀的站内链接（data-base-href 标注原始站内路径） */
function applyBaseLinks(){
  document.querySelectorAll('[data-base-href]').forEach(el => {
    const raw = el.getAttribute('data-base-href') || '';
    if (raw.charAt(0) === '/' && raw.charAt(1) !== '/') el.setAttribute('href', outer(raw));
  });
}
applyBaseLinks();

/* 清理敏感 DOM（登出 / 会话失效 / bfcache 恢复前） */
function clearSensitiveDom(){
  document.body.classList.add('auth-lost');
  realKey = '';
  keyShown = false;
  if ($('inBase')) $('inBase').value = '';
  if ($('inKey')) $('inKey').value = '';
  if ($('exBase')) $('exBase').value = '';
  if ($('exKey')) $('exKey').value = '';
  if ($('cmdText')) $('cmdText').textContent = '';
  if ($('newCookie')) $('newCookie').value = '';
  if ($('poolBody')) $('poolBody').innerHTML = '';
  if ($('taskBody')) $('taskBody').innerHTML = '';
  if ($('mediaGrid')) $('mediaGrid').innerHTML = '';
  try { if (typeof _lastRepoStatus !== 'undefined') _lastRepoStatus = null; } catch (e) {}
}

function renderSession(data){
  const box = $('sessionBox');
  if (box) { box.hidden = false; box.setAttribute('data-state', 'signed-in'); }
  const topbar = $('topbar');
  if (topbar) topbar.setAttribute('data-auth-state', 'signed-in');
  const btn = $('logoutBtn');
  if (btn) {
    btn.disabled = false;
    btn.setAttribute('aria-busy', 'false');
    btn.setAttribute('data-state', 'idle');
  }
  if ($('logoutLabel')) $('logoutLabel').textContent = tr('退出登录');
}

/* 首屏与 bfcache 恢复时获取当前会话（GET /admin/session）；401 走 handleUnauthorized() */
async function loadSession(){
  let r;
  try {
    r = await fetch(outer('/admin/session'), {
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Accept': 'application/json' }
    });
  } catch (e) {
    throw new Error('无法连接服务，请检查网络后重试');
  }
  let data = null;
  try { data = await r.json(); } catch (e) { data = null; }
  if (r.status === 401) {
    handleUnauthorized();
    throw new Error('未登录或凭据无效');
  }
  if (!r.ok) {
    const detail = data && typeof data.detail === 'string' ? data.detail : '';
    throw new Error(detail || '服务暂时不可用，请稍后重试');
  }
  csrfToken = data && typeof data.csrf_token === 'string' ? data.csrf_token : '';
  sessionVia = data && data.via ? data.via : null;
  authOK = true;
  unauthorizedRedirected = false;
  document.body.classList.remove('auth-lost');
  renderSession(data);
  return data;
}

/* 会话失效统一处理：api() 与 loadSession() 共用（唯一入口） */
function handleUnauthorized(){
  if (unauthorizedRedirected) return;
  unauthorizedRedirected = true;
  csrfToken = '';
  authOK = false;
  clearSensitiveDom();
  const u = new URL(location.href);
  u.searchParams.delete('key');
  const next = u.pathname + u.search;   // 已含 BASE 前缀
  location.replace(outer('/login') + '?next=' + encodeURIComponent(next) + '&reason=expired');
}

/* 退出登录：无论响应结果，清空本地状态并跳转登录页（不带 next） */
async function doLogout(){
  if (loggingOut) return;
  loggingOut = true;
  const token = csrfToken;
  const btn = $('logoutBtn');
  if (btn) {
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.setAttribute('data-state', 'loading');
  }
  if ($('topbar')) $('topbar').setAttribute('data-auth-state', 'signing-out');
  if ($('sessionBox')) $('sessionBox').setAttribute('data-state', 'signing-out');
  if ($('logoutLabel')) $('logoutLabel').textContent = tr('正在退出…');

  let target = outer('/login?reason=logout');
  try {
    const headers = { 'Accept': 'application/json' };
    if (token) headers['X-CSRF-Token'] = token;
    const r = await fetch(outer('/admin/logout'), {
      method: 'POST',
      credentials: 'same-origin',
      headers
    });
    let data = null;
    try { data = await r.json(); } catch (e) { data = null; }
    if (r.ok && data && typeof data.redirect === 'string') {
      const raw = data.redirect;
      if (raw.charAt(0) === '/' && raw.charAt(1) !== '/' && raw.charAt(1) !== '\\' &&
          !/[\u0000-\u001f]/.test(raw)) target = raw;
    }
  } catch (e) {}
  csrfToken = '';
  authOK = false;
  clearSensitiveDom();
  location.replace(target);
}

/* 浏览器后退 / bfcache 恢复：先清敏感 DOM，再重新校验会话并刷新数据 */
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  csrfToken = '';
  authOK = null;
  unauthorizedRedirected = false;
  loggingOut = false;
  clearSensitiveDom();
  loadSession()
    .then(() => { refreshAll(); })
    .catch(() => {});
});

function toast(msg, kind){
  const d = document.createElement('div');
  d.className = 'toast ' + (kind || '');
  d.textContent = msg;
  $('toasts').appendChild(d);
  setTimeout(() => { d.style.opacity = '0'; d.style.transition = '.3s'; }, 3600);
  setTimeout(() => d.remove(), 4000);
}

async function api(path, opts){
  opts = opts || {};
  opts.credentials = 'same-origin';
  opts.headers = Object.assign({'Content-Type':'application/json'}, opts.headers || {});
  const method = String(opts.method || 'GET').toUpperCase();
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken && !opts.headers['X-CSRF-Token']) {
    opts.headers['X-CSRF-Token'] = csrfToken;
  }
  let r;
  try {
    r = await fetch(outer(path), opts);
  } catch (e) {
    throw new Error('无法连接服务，请检查网络后重试');
  }
  const txt = await r.text();
  let data; try { data = JSON.parse(txt); } catch(e){ data = null; }
  if (r.status === 401){
    handleUnauthorized();
    throw new Error('未登录或凭据无效');
  }
  if (!r.ok) {
    let msg = '';
    if (data) {
      if (typeof data.detail === 'string') msg = data.detail;
      else if (Array.isArray(data.detail)) msg = data.detail.map(e => e.msg || 'Invalid value').join('; ');
      else if (typeof data.message === 'string') msg = data.message;
      else if (data.error) msg = typeof data.error === 'string' ? data.error : (data.error.message || JSON.stringify(data.error));
    }
    if (!msg && txt) {
      const statusHints = {
        400: '请求参数有误 (HTTP 400)，请检查输入内容',
        403: '服务器拒绝了该请求 (HTTP 403)，请确认登录状态与访问权限',
        404: '接口不存在 (HTTP 404)，可能是版本不匹配，请刷新页面或更新服务端',
        409: '账号或任务正在使用中，请稍后重试 (HTTP 409)',
        405: '服务端不支持该请求方式 (HTTP 405)，请刷新页面或更新服务端',
        413: '提交内容过大 (HTTP 413)，请减少本次提交的数据量后重试',
        429: '请求过于频繁 (HTTP 429)，请稍等片刻后重试',
        500: '服务端内部错误 (HTTP 500)，请稍后重试或查看服务器日志',
        502: '服务返回网关错误 (HTTP 502)，请稍后重试；持续失败请查看服务器日志',
        503: '服务暂时不可用 (HTTP 503)，可能正在重启或过载，请稍后重试',
        504: '网关超时 (HTTP 504)，上游处理时间过长，请稍后重试或调整反代超时设置',
      };
      msg = statusHints[r.status] || ('服务返回了无法解析的响应 (HTTP ' + r.status + ')，请稍后重试或查看服务器日志');
    }
    throw new Error(msg || ('HTTP ' + r.status));
  }
  return data;
}

function esc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function fmtBytes(n){
  if (!n && n !== 0) return '—';
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n/1024).toFixed(1) + ' KB';
  return (n/1048576).toFixed(2) + ' MB';
}
function fmtTime(ts){
  if (!ts) return '—';
  const d = new Date(ts * 1000);
  const p = n => String(n).padStart(2,'0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function ago(ts){
  if (!ts) return '从未';
  const s = Math.max(0, Math.floor(Date.now()/1000) - ts);
  if (s < 60) return s + ' 秒前';
  if (s < 3600) return Math.floor(s/60) + ' 分钟前';
  if (s < 86400) return Math.floor(s/3600) + ' 小时前';
  return Math.floor(s/86400) + ' 天前';
}
function cp(el){
  const t = el.parentElement.innerText.replace(/^(复制|Copy)\n?/, '');
  navigator.clipboard.writeText(t).then(() => toast('已复制', 'ok'));
}

/* ================= 页签 ================= */
function goTab(name){
  const b = document.querySelector(`nav.tabs button[data-t="${name}"]`);
  if (b) b.click();
}
function setCookieOpt(opt){
  document.querySelectorAll('.subtab[data-copt]').forEach(b => {
    const on = b.dataset.copt === opt;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('.copt-panel[data-copt-panel]').forEach(p => {
    p.classList.toggle('active', p.dataset.coptPanel === opt);
  });
  document.querySelectorAll('.copt-meta[data-copt-meta]').forEach(m => {
    m.classList.toggle('active', m.dataset.coptMeta === opt);
  });
  if (opt === 'cli' && $('inBase')) $('cmdText').textContent = buildCmd($('inBase').value);
}
document.querySelectorAll('nav.tabs button').forEach(b => {
  b.onclick = () => {
    closeMediaPreview();
    document.querySelectorAll('nav.tabs button').forEach(x => x.classList.remove('active'));
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    $('tab-' + b.dataset.t).classList.add('active');
    if (b.dataset.t === 'tasks') loadTasks();
    if (b.dataset.t === 'media') loadMedia();
    if (b.dataset.t === 'cookie') $('cmdText').textContent = buildCmd($('inBase').value);
  };
});
(() => {
  const hdr = document.querySelector('body > header');
  if (!hdr) return;
  const sync = () => document.documentElement.style.setProperty('--header-h', Math.ceil(hdr.getBoundingClientRect().height) + 'px');
  sync();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(sync).observe(hdr);
  window.addEventListener('resize', sync);
})();

/* ================= 接入信息 / API Key ================= */
let realKey = '';
let keyShown = false;

async function loadApikey(){
  const fallbackBase = location.origin + outer('/v1');
  try{
    const d = await api('/admin/apikey');
    realKey = d.api_key || '';
    $('inBase').value = d.base_url || fallbackBase;
    renderKey();
    fillExtFields(d.base_url);
    $('cmdText').textContent = buildCmd(d.base_url);
  }catch(e){
    if (authOK === false || document.body.classList.contains('auth-lost')) return;
    $('inBase').value = fallbackBase;
    fillExtFields('');
    $('cmdText').textContent = tr('（登录后这里会生成完整命令）');
  }
}

function maskKey(k){
  if (!k) return '';
  return k.length <= 14 ? k : k.slice(0, 8) + '••••••••••••••' + k.slice(-4);
}
function renderKey(){
  $('inKey').value = keyShown ? realKey : maskKey(realKey);
  $('keyEye').textContent = keyShown ? '隐藏' : '显示';
}
function toggleKey(){ keyShown = !keyShown; renderKey(); }

function buildCmd(baseUrl){
  const root = (baseUrl || (location.origin + BASE)).replace(/\/v1\/?$/, '').replace(/\/+$/, '');
  return `python get_muse_cookie.py --base ${root} --key ${realKey || '你的API_KEY'} --label muse-01`;
}

async function copyText(v){
  if (!v) return toast('没有可复制的内容', 'warn');
  try{
    await navigator.clipboard.writeText(v);
    toast('已复制到剪贴板', 'ok');
  }catch(e){
    const ta = document.createElement('textarea');   // 非 https 时的兜底
    ta.value = v; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('已复制到剪贴板', 'ok'); }
    catch(_){ toast('复制失败，请手动选中复制', 'warn'); }
    ta.remove();
  }
}
async function copyEl(id){ await copyText($(id).value); }
async function copyKey(){ await copyText(realKey); }
async function copyCmd(){ await copyText($('cmdText').textContent); }
async function copyExKey(){ await copyText($('exKey').value); }

/* 扩展方案：把 BASE URL / API Key 填进页面上的复制框 */
function fillExtFields(baseUrl){
  const root = (baseUrl || (location.origin + BASE))
    .replace(/\/v1\/?$/i, '').replace(/\/+$/, '');
  if ($('exBase')) $('exBase').value = root;
  if ($('exKey')) $('exKey').value = realKey || '';
}
async function loadExtFiles(){
  const el = $('extFiles');
  if (!el) return;
  el.textContent = '读取中…';
  try{
    const d = await api('/admin/extension/files');
    const files = d.files || [];
    el.innerHTML = files.length
      ? `包含 ${files.length} 个文件：` + files.map(f => `<code>${esc(f)}</code>`).join('、')
      : '（扩展目录为空，请检查部署）';
  }catch(e){
    el.textContent = '读取失败：' + e.message;
  }
}

async function rotateKey(){
  if (!confirm('重新生成 API Key？\n\n旧 Key 会立即失效，已经接入的下游项目必须同步更新，否则会报 401。')) return;
  try{
    const d = await api('/admin/apikey/rotate', {method:'POST'});
    realKey = d.api_key;
    keyShown = true; renderKey();
    $('cmdText').textContent = buildCmd($('inBase').value);
    toast('已生成新 Key 并立即生效，本页已自动更新', 'ok');
  }catch(e){ toast('生成失败：' + e.message, 'bad'); }
}

