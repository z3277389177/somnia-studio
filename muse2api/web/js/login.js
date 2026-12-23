/* ================= 登录页 /login（独立页面，不请求任何后台数据） =================
 * 对齐 ui-design.html v2 §05 / §08 / §09 / §10 与 api-contract.md v2 §3.1/§3.2/§5。
 * 中文为源文案，英文统一在 web/js/i18n.js 词典中维护。 */
(function(){
  'use strict';

  const $ = id => document.getElementById(id);
  const tr = s => (typeof t === 'function' ? t(s) : s);
  const isEn = () => (typeof LANG !== 'undefined' && LANG === 'en');

  const BASE = (() => {
    const meta = document.querySelector('meta[name="muse2api-base"]');
    let raw = meta ? (meta.getAttribute('content') || '') : '';
    if (!raw || raw === '__MUSE2API_BASE__') return '';
    raw = raw.trim();
    if (!raw) return '';
    if (raw.charAt(0) !== '/') raw = '/' + raw;
    return raw.replace(/\/+$/, '');
  })();
  const outer = path => BASE + path;

  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
      ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  /* ---------- 旧查询参数清理（不读取 ?key=，不预填） ---------- */
  (function stripLegacyKey(){
    try {
      const u = new URL(location.href);
      if (u.searchParams.has('key')) {
        u.searchParams.delete('key');
        history.replaceState(null, '', u.pathname + u.search + u.hash);
      }
    } catch (e) {}
  })();

  /* ---------- 图标 ---------- */
  const ICON_ERROR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
  const ICON_WARN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
  const ICON_CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>';
  const ICON_COPY = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

  /* ---------- 状态定义 ---------- */
  const ERRORS = {
    empty:       { kind:'error', msg:'请输入管理员密码', state:'error-empty', invalid:true,  clear:true,  focus:true },
    credentials: { kind:'error', msg:'管理员密码错误，请检查后重试', state:'error-credentials', invalid:true, clear:true, focus:true },
    format:      { kind:'error', msg:'请求格式不支持', state:'error-credentials', invalid:true, clear:true, focus:true },
    rate:        { kind:'warn',  msg:'尝试过于频繁，请稍后再试', state:'error-rate', invalid:false, clear:true, focus:true },
    network:     { kind:'error', msg:'无法连接服务，请检查网络后重试', state:'error-network', invalid:false, clear:false, focus:false },
    server:      { kind:'error', msg:'服务暂时不可用，请稍后重试', state:'error-server', invalid:false, clear:false, focus:false },
    other:       { kind:'error', msg:'服务暂时不可用，请稍后重试', state:'error-server', invalid:false, clear:false, focus:false }
  };
  const NOTICES = {
    expired: { kind:'warn', text:'登录已失效，请重新登录', icon: ICON_WARN },
    logout:  { kind:'ok',   text:'已退出登录', icon: ICON_CHECK }
  };

  /* ---------- 密码获取说明面板内容（中文源；英文由 web/js/i18n.js 词典提供） ----------
   * HTML 块通过 data-i18n 键映射到 I18N_EN_HTML；代码块纯文本经 tr() 映射到 I18N_EN。 */
  const HELP = {
    admin: {
      title: '管理员密码',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
      badge: 'MUSE2API_ADMIN_PASSWORD',
      intro: '独立管理员密码只用于登录本后台，与 <code>MUSE2API_KEY</code> 相互独立；<b>不提供网页内修改入口</b>（TD-01）。首次启动自动生成 <code>adm_</code> + 48 位十六进制，或由部署时设置的 <code>MUSE2API_ADMIN_PASSWORD</code> 指定（显式环境变量优先）；查看与重置均在服务器本地完成。重置后旧密码立即不可登录，<b>所有已登录设备上的会话立即失效</b>，需重新登录；不影响 <code>MUSE2API_KEY</code> 与 <code>/v1</code> 调用。',
      cells: {
        docker: {
          source: '首次启动自动生成（<code>adm_</code> + 48 位十六进制）并写入数据卷；或由宿主 <code>.env</code> / compose 传入 <code>MUSE2API_ADMIN_PASSWORD</code> 指定（显式环境变量优先）。',
          view: '自动生成：数据卷 <code>/app/data/admin_password</code>（默认映射宿主机 <code>./data/admin_password</code>，权限 0600）；显式指定：查看宿主 <code>.env</code> 或部署平台环境变量。',
          reset: '自动生成：删除 <code>./data/admin_password</code> 后 <code>docker compose restart muse2api</code> 重新生成；或改写宿主 <code>.env</code> 的 <code>MUSE2API_ADMIN_PASSWORD=</code> 后 <code>docker compose up -d</code> 重建/重启。重置后旧密码立即失效，所有既有会话失效。',
          code: `# 查看（自动生成）\ndocker compose exec muse2api cat /app/data/admin_password\n# 或宿主机：cat ./data/admin_password\n# 重置（自动生成）：删除后重启\nrm ./data/admin_password && docker compose restart muse2api`
        },
        source: {
          source: '首次启动自动生成（<code>adm_</code> + 48 位十六进制）并写入项目根 <code>.env</code>；或部署前在 systemd unit / shell 显式设置 <code>MUSE2API_ADMIN_PASSWORD</code>（显式环境变量优先）。',
          view: '源码部署以 <code>/opt/muse2api</code> 为例：查看 <code>/opt/muse2api/.env</code> 的 <code>MUSE2API_ADMIN_PASSWORD=</code> 行；若显式设置了环境变量，则查看 systemd unit / shell 环境。',
          reset: '编辑 <code>/opt/muse2api/.env</code> 修改或删除该行（删除则下次启动自动生成），再执行 <code>sudo systemctl restart muse2api</code>；若为显式环境变量，需修改环境变量本身。重置后旧密码立即失效，所有既有会话失效。',
          code: `sudo -u ubuntu grep '^MUSE2API_ADMIN_PASSWORD=' /opt/muse2api/.env\n# 编辑 /opt/muse2api/.env 后重启\nsudo systemctl restart muse2api`
        },
        windows: {
          source: '首次启动自动生成（<code>adm_</code> + 48 位十六进制）并写入项目根 <code>.env</code>；或由系统 / 进程环境变量 <code>MUSE2API_ADMIN_PASSWORD</code> 显式指定（优先）。',
          view: '项目根 <code>.env</code> 的 <code>MUSE2API_ADMIN_PASSWORD=</code> 行（可用 PowerShell 命令查看），或系统 / 进程环境变量。',
          reset: '编辑项目根 <code>.env</code> 修改或删除该行（删除则下次启动自动生成），再执行 <code>deploy\\windows\\muse2api.bat restart</code>；若为显式环境变量，需修改环境变量本身。重置后旧密码立即失效，所有既有会话失效。',
          code: `Select-String -Path .env -Pattern '^MUSE2API_ADMIN_PASSWORD='\n# 编辑 .env 后重启\ndeploy\\windows\\muse2api.bat restart`
        }
      },
      warning: '<b>注意：</b>无网页内修改密码入口（TD-01），请在服务器本地修改或重置；重置后所有已登录设备需重新登录。登录页只接受独立管理员密码，<code>MUSE2API_KEY</code> 不能用于登录。'
    },
    apikey: {
      title: 'MUSE2API_KEY',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
      badge: 'MUSE2API_KEY',
      intro: '<code>MUSE2API_KEY</code> 用于下游 <code>/v1/*</code> 接口鉴权，并保留管理 API 的 Header Key 兼容（<code>Authorization: Bearer</code> 或 <code>x-api-key</code>）。它<strong>不能</strong>用于登录页登录；轮换后旧密钥立即失效，请同步更新下游调用方。',
      cells: {
        docker: {
          source: '未显式设置 <code>MUSE2API_KEY</code> 时，首次启动自动生成 <code>m2a_</code> + 48 位十六进制；显式设置时以部署环境变量为准。',
          view: '自动生成时位于数据卷 <code>/app/data/muse2api.key</code>（默认映射宿主机 <code>./data/muse2api.key</code>）；显式设置时查看宿主机 <code>.env</code> 或部署平台环境变量。',
          reset: '登录后进入「系统设置 → 接入信息」点击「重新生成」；若密钥由部署环境显式指定会返回 409，需修改 <code>MUSE2API_KEY</code> 后重建/重启容器。轮换后旧密钥立即失效。',
          code: `cat ./data/muse2api.key      # 自动生成：宿主机数据卷路径\ngrep '^MUSE2API_KEY=' .env  # 显式设置：宿主机 .env`
        },
        source: {
          source: '首次启动自动生成并写入项目根 <code>.env</code> 的 <code>MUSE2API_KEY=</code>，或部署前在 <code>.env</code> 中指定。',
          view: '项目根 <code>.env</code> 的 <code>MUSE2API_KEY=</code> 条目；文件权限受限，不要提交到 Git。',
          reset: '登录后进入「系统设置 → 接入信息」重新生成（写回 <code>.env</code>），或修改 <code>.env</code> 后重启服务。轮换后旧密钥立即失效。',
          code: `grep '^MUSE2API_KEY=' .env`
        },
        windows: {
          source: '同源码部署：读取项目根 <code>.env</code> 的 <code>MUSE2API_KEY</code>；以仓库 Windows 部署脚本为准。',
          view: '项目根 <code>.env</code> 的 <code>MUSE2API_KEY=</code> 条目。',
          reset: '登录后进入「系统设置 → 接入信息」重新生成，或修改 <code>.env</code> 后按 Windows 部署脚本重启服务。轮换后旧密钥立即失效。',
          code: `Select-String '^MUSE2API_KEY=' .env`
        }
      },
      warning: '<b>注意：</b><code>MUSE2API_KEY</code> 同时可作为管理 API 的 Header Key 兼容凭据，不要公开给不可信下游；轮换后请同步更新下游调用方与脚本。'
    }
  };
  const DEPLOY_LABELS = { docker: 'Docker Compose', source: '源码 · systemd', windows: 'Windows 裸机' };

  /* ---------- DOM 引用 ---------- */
  const page = $('loginPage');
  const form = $('loginForm');
  const input = $('adminPassword');
  const submitBtn = $('loginSubmit');
  const submitLabel = $('loginSubmitLabel');
  const errorBox = $('loginError');
  const errorText = $('loginErrorText');
  const errorIcon = $('loginErrorIcon');
  const noticeBox = $('loginNotice');
  const noticeText = $('loginNoticeText');
  const noticeIcon = $('loginNoticeIcon');
  const pwToggle = $('togglePassword');
  const helpToggle = $('helpToggle');
  const helpPanel = $('helpPanel');
  const helpContent = $('helpContent');
  const helpWarningText = $('helpWarningText');
  const redirectLink = $('loginRedirectLink');

  /* ---------- 运行状态 ---------- */
  let errorKey = null;
  let errorMessage = '';
  let notice = null;
  let loading = false;
  let redirecting = false;
  let pwVisible = false;
  let credKey = 'admin';
  let deployKey = 'docker';
  const isMobile = !!(window.matchMedia && window.matchMedia('(max-width: 767px)').matches);
  let helpOpen = !isMobile;

  /* ---------- URL 参数（reason 白名单；next 原样回传） ---------- */
  const params = new URLSearchParams(location.search);
  const rawReason = params.get('reason');
  if (rawReason === 'expired') notice = 'expired';
  else if (rawReason === 'logout') notice = 'logout';
  const rawNext = params.get('next');
  if (rawNext !== null) $('loginNext').value = rawNext;

  /* ---------- 语言控件 ---------- */
  (function initLanguage(){
    if (isEn()) document.documentElement.lang = 'en';
    else document.documentElement.lang = 'zh-CN';
    const btn = $('loginLangBtn');
    const label = $('loginLangLabel');
    if (label) label.textContent = isEn() ? '中文' : 'EN';
    if (btn) {
      btn.setAttribute('aria-label', isEn() ? 'Switch to Chinese' : '切换为英文');
      btn.addEventListener('click', () => {
        const nextLang = isEn() ? 'zh' : 'en';
        if (typeof setLang === 'function') setLang(nextLang);
        else {
          try { localStorage.setItem('muse2api_lang', nextLang); } catch (e) {}
          location.reload();
        }
      });
    }
  })();

  if (redirectLink) redirectLink.setAttribute('href', outer('/admin'));

  /* ---------- 渲染 ---------- */
  function stateName(){
    if (redirecting) return 'redirecting';
    if (loading) return 'submitting';
    if (errorKey) return ERRORS[errorKey].state;
    if (notice === 'expired') return 'notice-expired';
    if (notice === 'logout') return 'notice-loggedout';
    return 'initial';
  }

  function renderPwToggle(){
    input.type = pwVisible ? 'text' : 'password';
    pwToggle.setAttribute('aria-pressed', pwVisible ? 'true' : 'false');
    pwToggle.setAttribute('aria-label', tr(pwVisible ? '隐藏密码' : '显示密码'));
  }

  function resetPwVisibility(){
    pwVisible = false;
    renderPwToggle();
  }

  function render(){
    page.setAttribute('data-state', stateName());

    if (notice) {
      const n = NOTICES[notice];
      noticeBox.hidden = false;
      noticeBox.setAttribute('data-kind', n.kind);
      noticeIcon.innerHTML = n.icon;
      noticeText.textContent = tr(n.text);
    } else {
      noticeBox.hidden = true;
      noticeBox.removeAttribute('data-kind');
      noticeIcon.innerHTML = '';
      noticeText.textContent = '';
    }

    const def = errorKey ? ERRORS[errorKey] : null;
    if (def) {
      errorBox.hidden = false;
      errorBox.setAttribute('data-kind', def.kind);
      errorIcon.innerHTML = def.kind === 'warn' ? ICON_WARN : ICON_ERROR;
      errorText.textContent = tr(errorMessage || def.msg);
      input.setAttribute('aria-invalid', def.invalid ? 'true' : 'false');
    } else {
      errorBox.hidden = true;
      errorBox.removeAttribute('data-kind');
      errorIcon.innerHTML = '';
      errorText.textContent = '';
      input.removeAttribute('aria-invalid');
    }

    form.setAttribute('aria-busy', loading ? 'true' : 'false');
    submitBtn.disabled = loading;
    submitBtn.setAttribute('aria-busy', loading ? 'true' : 'false');
    submitLabel.textContent = tr(loading ? '正在登录…' : '登录');
    input.disabled = loading;
    pwToggle.disabled = loading;

    if (redirecting) form.setAttribute('aria-hidden', 'true');
    else form.removeAttribute('aria-hidden');

    renderPwToggle();
  }

  function focusPassword(){
    if (loading || redirecting) return;
    try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); }
  }

  function setError(name, detail){
    const def = ERRORS[name] || ERRORS.other;
    errorKey = ERRORS[name] ? name : 'other';
    errorMessage = typeof detail === 'string' ? detail.trim() : '';
    loading = false;
    redirecting = false;
    if (def.clear) input.value = '';
    resetPwVisibility();
    render();
    if (def.focus) setTimeout(focusPassword, 30);
  }

  /* ---------- 登录提交 ---------- */
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (loading || redirecting) return;
    const password = input.value;
    if (!password.trim()) {
      setError('empty');
      return;
    }
    errorKey = null;
    errorMessage = '';
    loading = true;
    render();

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 20000) : null;
    let res;
    try {
      res = await fetch(outer('/login'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify({ password, next: $('loginNext').value }),
        signal: controller ? controller.signal : undefined
      });
    } catch (e) {
      if (timer) clearTimeout(timer);
      setError('network');
      return;
    }
    if (timer) clearTimeout(timer);

    let text = '';
    try { text = await res.text(); } catch (e) { text = ''; }
    let data = null;
    if (text) { try { data = JSON.parse(text); } catch (e) { data = null; } }

    if (res.ok) {
      const rawRedirect = data && typeof data.redirect === 'string' ? data.redirect : '';
      const safeRedirect = rawRedirect.charAt(0) === '/' && rawRedirect.charAt(1) !== '/' &&
        rawRedirect.charAt(1) !== '\\' && !/[\u0000-\u001f]/.test(rawRedirect);
      const target = safeRedirect ? rawRedirect : outer('/admin');
      loading = false;
      redirecting = true;
      input.value = '';
      resetPwVisibility();
      if (redirectLink) redirectLink.setAttribute('href', target);
      render();
      location.assign(target);
      return;
    }

    const detail = data && typeof data.detail === 'string' ? data.detail : '';
    if (res.status === 400) setError('empty', detail);
    else if (res.status === 401) setError('credentials', detail);
    else if (res.status === 415) setError('format', detail);
    else if (res.status === 429) setError('rate', detail);
    else if (res.status >= 500) setError('server');
    else setError('other', detail);
  });

  input.addEventListener('input', () => {
    if (errorKey === 'empty' || errorKey === 'credentials' || errorKey === 'format') {
      errorKey = null;
      errorMessage = '';
      render();
    }
  });

  pwToggle.addEventListener('mousedown', e => e.preventDefault());
  pwToggle.addEventListener('click', () => {
    if (loading) return;
    pwVisible = !pwVisible;
    renderPwToggle();
    focusPassword();
  });

  /* ---------- 说明面板：折叠 / tabs / 内容 / 复制 ---------- */
  function applyHelpOpen(){
    helpToggle.setAttribute('aria-expanded', helpOpen ? 'true' : 'false');
    helpPanel.hidden = !helpOpen;
  }

  function setTabState(id, selected){
    const el = $(id);
    if (!el) return;
    el.setAttribute('aria-selected', selected ? 'true' : 'false');
    el.tabIndex = selected ? 0 : -1;
  }

  function renderHelp(){
    const cred = HELP[credKey];
    const cell = cred.cells[deployKey];

    setTabState('helpAdminPassword', credKey === 'admin');
    setTabState('helpApiKey', credKey === 'apikey');
    setTabState('helpDeployDocker', deployKey === 'docker');
    setTabState('helpDeploySource', deployKey === 'source');
    setTabState('helpDeployWindows', deployKey === 'windows');
    helpContent.setAttribute('aria-labelledby', credKey === 'admin' ? 'helpAdminPassword' : 'helpApiKey');

    const keyBase = 'login-help-' + credKey + '-' + deployKey;
    let html = '';
    html += '<div class="help-head">';
    html +=   '<h3>' + cred.icon + ' ' + esc(tr(cred.title)) + '</h3>';
    if (cred.badge) html += '<span class="tag-src">' + esc(cred.badge) + '</span>';
    html +=   '<span class="tag-src">' + esc(tr(DEPLOY_LABELS[deployKey])) + '</span>';
    html += '</div>';
    html += '<p class="help-intro" style="margin-top:0" data-i18n="login-help-' + credKey + '-intro">' + cred.intro + '</p>';
    html += '<dl class="help-grid">';
    html +=   '<div class="item"><dt>' + esc(tr('初始来源')) + '</dt><dd data-i18n="' + keyBase + '-source">' + cell.source + '</dd></div>';
    html +=   '<div class="item"><dt>' + esc(tr('查看位置')) + '</dt><dd data-i18n="' + keyBase + '-view">' + cell.view + '</dd></div>';
    html +=   '<div class="item"><dt>' + esc(tr('重置方式')) + '</dt><dd data-i18n="' + keyBase + '-reset">' + cell.reset + '</dd></div>';
    html += '</dl>';
    html += '<div class="code-box"><pre><code>' + esc(tr(cell.code)) + '</code></pre>';
    html +=   '<button class="copy-btn" type="button" aria-label="' + esc(tr('复制')) + '">';
    html +=     ICON_COPY;
    html +=     '<span>' + esc(tr('复制')) + '</span>';
    html +=   '</button></div>';
    helpContent.innerHTML = html;

    helpWarningText.innerHTML = '<span data-i18n="login-help-' + credKey + '-warning">' + cred.warning + '</span>';

    if (isEn() && typeof translateTree === 'function') {
      translateTree(helpContent);
      translateTree(helpWarningText);
    }
  }

  function bindTablist(tabIds, keys, onSelect){
    const buttons = tabIds.map(id => $(id));
    buttons.forEach((btn, idx) => {
      if (!btn) return;
      btn.addEventListener('click', () => {
        onSelect(keys[idx]);
        renderHelp();
      });
      btn.addEventListener('keydown', e => {
        let nextIdx = -1;
        if (e.key === 'ArrowRight') nextIdx = (idx + 1) % buttons.length;
        else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + buttons.length) % buttons.length;
        else if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = buttons.length - 1;
        if (nextIdx < 0) return;
        e.preventDefault();
        onSelect(keys[nextIdx]);
        renderHelp();
        buttons[nextIdx].focus();
      });
    });
  }

  helpToggle.addEventListener('click', () => {
    helpOpen = !helpOpen;
    applyHelpOpen();
  });

  bindTablist(['helpAdminPassword', 'helpApiKey'], ['admin', 'apikey'], key => { credKey = key; });
  bindTablist(['helpDeployDocker', 'helpDeploySource', 'helpDeployWindows'], ['docker', 'source', 'windows'], key => { deployKey = key; });

  function fallbackCopy(text){
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  helpContent.addEventListener('click', async e => {
    const btn = e.target && e.target.closest ? e.target.closest('.copy-btn') : null;
    if (!btn) return;
    const box = btn.closest('.code-box');
    const pre = box ? box.querySelector('pre') : null;
    const text = pre ? pre.textContent : '';
    if (!text) return;
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (e) { ok = false; }
    if (!ok) ok = fallbackCopy(text);
    if (!ok) return;
    const label = btn.querySelector('span');
    btn.classList.add('copied');
    if (label) label.textContent = tr('已复制');
    btn.setAttribute('aria-label', tr('已复制'));
    clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(() => {
      btn.classList.remove('copied');
      if (label) label.textContent = tr('复制');
      btn.setAttribute('aria-label', tr('复制'));
    }, 1500);
  });

  /* ---------- 初始化 ---------- */
  applyHelpOpen();
  renderHelp();
  render();
  setTimeout(focusPassword, 30);
})();
