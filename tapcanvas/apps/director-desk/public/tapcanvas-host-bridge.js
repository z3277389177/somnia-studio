/**
 * TapCanvas 嵌入宿主桥。
 *
 * 导演台桌面版由 Electron 主进程提供 `window.directorDesktop`（AI 运行、技能、文件、更新、MCP）。
 * 被 TapCanvas Web 以同源 iframe 嵌入时没有 Electron，本脚本改用 postMessage 与父页面通话，
 * 在子文档里安装同名的 `window.directorDesktop`，让导演台自身的 AI 面板直接跑在 TapCanvas 的
 * AI 对话链路上，而不是退回「网页版不可用」的降级态。
 *
 * 必须在导演台模块入口之前执行：导演台在模块初始化时读取 window.directorDesktop。
 *
 * 只提供当前确实存在的能力；桌面专属能力（软件更新、MCP 服务、本机文件目录）不伪装，
 * 相应入口由导演台按能力存在性自行降级。
 *
 * 成片上传与工程下载发生在父页面，导演台自己的导出进度条看不到这一段；父页面用
 * kind:'notice' 把进度与结果推过来，这里在右下角渲染一条宿主状态条，不改导演台上游 UI。
 */
(function installTapCanvasHostBridge() {
  'use strict';

  // 只有真的被嵌入时才安装；独立打开导演台时保持原生网页版行为。
  if (window.parent === window) return;

  var pending = new Map();
  var seq = 0;
  var eventHandlers = [];
  var toolHandler = null;
  var toolReadySent = false;
  var noticeEl = null;
  var noticeTimer = null;

  function ensureNotice() {
    if (noticeEl) return noticeEl;
    if (!document.body) return null;
    var style = document.createElement('style');
    style.textContent = [
      '#tc-host-notice{position:fixed;right:18px;bottom:18px;z-index:2147483000;display:flex;align-items:center;gap:10px;max-width:min(440px,calc(100vw - 36px));padding:10px 14px 10px 12px;border:1px solid rgba(212,215,220,.14);border-radius:12px;background:rgba(21,21,23,.96);box-shadow:inset 0 1px 0 rgba(255,255,255,.06),0 12px 32px rgba(0,0,0,.45);color:#f4f5f7;font:12px/1.45 Inter,-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;pointer-events:none}',
      '#tc-host-notice .tc-host-notice__icon{flex:0 0 auto;width:8px;height:8px;border-radius:50%;background:#9aa1ac}',
      '#tc-host-notice .tc-host-notice__text{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}',
      '#tc-host-notice .tc-host-notice__bar{flex:0 0 72px;height:3px;border-radius:2px;background:rgba(255,255,255,.1);overflow:hidden}',
      '#tc-host-notice .tc-host-notice__bar i{display:block;height:100%;width:0;background:#f4f5f7;transition:width 160ms ease}',
      '#tc-host-notice--uploading .tc-host-notice__icon{background:#e6b86a;animation:tc-host-pulse 1.1s ease-in-out infinite}',
      '#tc-host-notice--hosted .tc-host-notice__icon{background:#34d399}',
      '#tc-host-notice--downloading .tc-host-notice__icon{background:#9aa1ac}',
      '#tc-host-notice--failed{border-color:rgba(248,113,113,.4)}',
      '#tc-host-notice--failed .tc-host-notice__icon{background:#f87171}',
      '@keyframes tc-host-pulse{0%,100%{opacity:.45}50%{opacity:1}}',
    ].join('');
    document.head.appendChild(style);
    noticeEl = document.createElement('div');
    noticeEl.id = 'tc-host-notice';
    noticeEl.setAttribute('role', 'status');
    noticeEl.setAttribute('aria-live', 'polite');
    noticeEl.innerHTML = '<span class="tc-host-notice__icon"></span><span class="tc-host-notice__text"></span><span class="tc-host-notice__bar"><i></i></span>';
    document.body.appendChild(noticeEl);
    return noticeEl;
  }

  function scheduleHide(delay) {
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(function () {
      noticeTimer = null;
      if (noticeEl && noticeEl.parentNode) noticeEl.parentNode.removeChild(noticeEl);
      noticeEl = null;
    }, delay);
  }

  function showNotice(data) {
    var el = ensureNotice();
    if (!el) return;
    if (noticeTimer) { clearTimeout(noticeTimer); noticeTimer = null; }
    var text = el.querySelector('.tc-host-notice__text');
    var bar = el.querySelector('.tc-host-notice__bar');
    var fill = bar.firstElementChild;
    el.className = 'tc-host-notice tc-host-notice--' + (data.phase || 'uploading');
    if (data.phase === 'uploading') {
      var percent = Math.max(0, Math.min(100, Math.round((Number(data.fraction) || 0) * 100)));
      text.textContent = '正在上传到画布 · ' + percent + '%' + (data.name ? ' · ' + data.name : '');
      bar.style.display = '';
      fill.style.width = percent + '%';
    } else if (data.phase === 'hosted') {
      text.textContent = '成片已添加到画布' + (data.name ? ' · ' + data.name : '');
      bar.style.display = 'none';
      scheduleHide(3200);
    } else if (data.phase === 'downloading') {
      text.textContent = '工程文件已开始下载，请在浏览器下载列表确认' + (data.name ? ' · ' + data.name : '');
      bar.style.display = 'none';
      scheduleHide(4200);
    } else {
      text.textContent = data.error || '成片上传失败';
      bar.style.display = 'none';
      scheduleHide(9000);
    }
  }

  function call(method, args) {
    return new Promise(function (resolve) {
      var id = ++seq;
      pending.set(id, resolve);
      window.parent.postMessage({ __tcDirectorDesk: true, kind: 'call', id: id, method: method, args: args }, window.location.origin);
    });
  }

  function replyTool(id, result) {
    window.parent.postMessage({ __tcDirectorDesk: true, kind: 'toolResult', id: id, result: result }, window.location.origin);
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window.parent || event.origin !== window.location.origin) return;
    var data = event.data;
    if (!data || data.__tcDirectorDesk !== true) return;

    if (data.kind === 'result') {
      var resolve = pending.get(data.id);
      if (!resolve) return;
      pending.delete(data.id);
      resolve(data.error ? { ok: false, error: String(data.error) } : (data.result || { ok: false, error: '宿主返回为空' }));
      return;
    }

    if (data.kind === 'event') {
      for (var i = 0; i < eventHandlers.length; i++) {
        try { eventHandlers[i](data.data); } catch (error) { /* 单个订阅者异常不影响其它订阅者 */ }
      }
      return;
    }

    if (data.kind === 'notice') {
      try { showNotice(data.data || {}); } catch (error) { /* 提示条失败不影响交付本身 */ }
      return;
    }

    if (data.kind === 'tool') {
      var call = data.data || {};
      if (!toolHandler) { replyTool(call.id, { ok: false, error: '导演台工具执行器尚未就绪' }); return; }
      Promise.resolve()
        .then(function () { return toolHandler(call.name, call.args || {}); })
        .then(function (result) { replyTool(call.id, result); })
        .catch(function (error) { replyTool(call.id, { ok: false, error: String((error && error.message) || error) }); });
    }
  });

  window.directorDesktop = {
    profiles: function () { return call('profiles'); },
    configure: function (data) { return call('configure', data); },
    test: function (id) { return call('test', id); },
    conversation: function () { return call('conversation'); },
    newConversation: function () { return call('newConversation'); },
    run: function (data) { return call('run', data); },
    stop: function () { return call('stop'); },
    skills: function (data) { return call('skills', data); },
    copyText: function (text) { return call('copyText', text); },
    // 导出交付：TapCanvas 侧把成片上传并落到画布节点，而不是写本机目录。
    files: function (action, data) { return call('files', { action: action, data: data }); },
    // 交付方式的展示文案由宿主决定，避免嵌到画布后仍写「默认导出目录」。
    exportLabel: '添加到画布 · 自动上传',
    exportHelp: '上传到 TapCanvas 资产并生成一个视频节点，接在导演台节点右侧。',
    onEvent: function (callback) {
      eventHandlers.push(callback);
      return function () {
        var index = eventHandlers.indexOf(callback);
        if (index >= 0) eventHandlers.splice(index, 1);
      };
    },
    onTool: function (callback) {
      toolHandler = callback;
      if (!toolReadySent) {
        toolReadySent = true;
        window.parent.postMessage({ __tcDirectorDesk: true, kind: 'toolsReady' }, window.location.origin);
      }
      return function () { if (toolHandler === callback) toolHandler = null; };
    },
  };
})();
