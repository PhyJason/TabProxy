// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 PhyJason (https://github.com/PhyJason/TabProxy)

(function () {
  'use strict';
  if (window.top !== window) return;
  if (typeof window.__tabProxyWidgetCleanup === 'function') {
    try { window.__tabProxyWidgetCleanup(); } catch { /* ignore */ }
  }
  const staleHost = document.getElementById('tabproxy-flclash-root');
  if (staleHost) staleHost.remove();

  const POS_KEY = 'tabproxy.widgetPos';
  const SETTINGS_KEY = 'tabproxy.settings';
  const api = typeof browser !== 'undefined' ? browser : chrome;

  let state = {
    proxied: false,
    effectiveTimeZone: 'Asia/Tokyo',
    settings: {
      theme: 'dark',
      activeMode: 'claude',
      showFloatingWidget: true,
    },
  };
  let panelOpen = false;
  let dragging = false;
  let dragMoved = false;

  const host = document.createElement('div');
  host.id = 'tabproxy-flclash-root';
  host.setAttribute('data-author', 'PhyJason');
  host.setAttribute('data-repo', 'https://github.com/PhyJason/TabProxy');
  host.style.cssText = 'position:fixed;right:18px;bottom:96px;z-index:2147483647;pointer-events:auto;font-family:"Microsoft YaHei UI",system-ui,sans-serif;';
  const shadow = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif; }
    .wrap {
      --bg: rgba(15, 19, 23, 0.94);
      --panel-bg: rgba(18, 23, 28, 0.97);
      --inset: #0c0f12;
      --line: rgba(255, 255, 255, 0.16);
      --ink: #e9efec;
      --dim: #9aa5a2;
      --green: #34d399;
      --green-bg: rgba(52, 211, 153, 0.14);
      --green-glow: rgba(52, 211, 153, 0.3);
      --shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      --tip-bg: #1e252c;
      --tip-ink: #f8fafc;
      position: relative; display: flex; flex-direction: column; align-items: flex-end; gap: 8px; user-select: none;
    }
    .wrap[data-theme="light"] {
      --bg: rgba(255, 255, 255, 0.94);
      --panel-bg: rgba(255, 255, 255, 0.98);
      --inset: #eef2f6;
      --line: rgba(15, 23, 42, 0.14);
      --ink: #111827;
      --dim: #64748b;
      --green: #059669;
      --green-bg: rgba(5, 150, 105, 0.12);
      --green-glow: rgba(5, 150, 105, 0.24);
      --shadow: 0 8px 24px rgba(15, 23, 42, 0.16);
      --tip-bg: #1e293b;
      --tip-ink: #f8fafc;
    }
    .wrap.hidden { display: none; }
    @keyframes pulseDot {
      0%, 100% { box-shadow: 0 0 0 0 var(--green-glow), 0 0 6px var(--green); }
      50% { box-shadow: 0 0 0 4px transparent, 0 0 10px var(--green); }
    }
    .pill {
      display: inline-flex; align-items: center;
      border-radius: 999px;
      background: var(--bg);
      border: 1px solid var(--line);
      box-shadow: var(--shadow);
      backdrop-filter: blur(12px);
      overflow: hidden;
      transition: border-color .2s ease, box-shadow .2s ease, background-color .2s ease;
    }
    .pill.on {
      border-color: var(--green);
      box-shadow: 0 6px 22px var(--green-glow);
    }
    .btn-main {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 7px 11px 7px 12px;
      border: 0; background: transparent; color: var(--ink);
      font-size: 12px; font-weight: 600; cursor: pointer;
      transition: transform .12s ease, color .18s ease;
    }
    .btn-main:active { transform: scale(0.96); }
    .pill.on .btn-main { color: var(--green); }
    .dot {
      width: 8px; height: 8px; border-radius: 50%;
      background: var(--dim); flex: 0 0 auto;
    }
    .pill.on .dot {
      background: var(--green);
      animation: pulseDot 2.2s ease-in-out infinite;
    }
    .btn-exp {
      border: 0; border-left: 1px solid var(--line);
      background: transparent; color: var(--dim);
      padding: 7px 9px; font-size: 11px; cursor: pointer;
      transition: color .15s ease, background-color .15s ease;
    }
    .btn-exp:hover { color: var(--ink); background: var(--green-bg); }
    .panel {
      width: 236px; padding: 10px; border-radius: 12px;
      background: var(--panel-bg);
      border: 1px solid var(--line);
      box-shadow: var(--shadow);
      color: var(--ink); font-size: 11.5px;
      display: flex; flex-direction: column; gap: 8px;
      animation: panelIn .16s ease-out;
    }
    @keyframes panelIn {
      from { opacity: 0; transform: translateY(6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .panel[hidden] { display: none; }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
    .lbl { color: var(--dim); font-size: 11px; flex: 0 0 auto; }
    select {
      flex: 1; background: var(--inset); color: var(--ink);
      border: 1px solid var(--line); border-radius: 6px;
      padding: 4px 6px; font-size: 11px; outline: none;
    }
    .act-btn {
      width: 100%; padding: 6px 8px; border-radius: 7px;
      border: 1px solid var(--green);
      background: var(--green-bg); color: var(--green);
      font-size: 11.5px; font-weight: 600; cursor: pointer;
      transition: transform .12s ease, opacity .15s ease;
    }
    .act-btn:active { transform: scale(0.98); }
    .ghost-btn {
      border: 1px solid var(--line); background: var(--inset);
      color: var(--dim); border-radius: 6px; padding: 4px 7px; font-size: 10.5px; cursor: pointer;
      flex: 1; text-align: center;
    }
    .ghost-btn:hover { color: var(--ink); border-color: var(--green); }
    .res {
      background: var(--inset); border: 1px solid var(--line);
      border-radius: 7px; padding: 6px 8px; font-size: 10.5px; line-height: 1.5;
      color: var(--ink); white-space: pre-line;
    }
    .res[hidden] { display: none; }
    .tp-tip {
      position: fixed; z-index: 2147483647; max-width: 220px;
      padding: 6px 9px; border-radius: 7px;
      background: var(--tip-bg); color: var(--tip-ink);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 8px 20px rgba(0, 0, 0, 0.35);
      font-size: 10.5px; line-height: 1.45; pointer-events: none;
      opacity: 0; transform: translateY(4px);
      transition: opacity .14s ease, transform .14s ease;
    }
    .tp-tip.show { opacity: 1; transform: translateY(0); }
    .tp-tip[hidden] { display: none; }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation-duration: 0.01ms !important;
        animation-iteration-count: 1 !important;
        transition-duration: 0.01ms !important;
      }
    }
  `;

  const wrap = document.createElement('div');
  wrap.className = 'wrap';
  wrap.setAttribute('data-theme', 'dark');

  const panel = document.createElement('div');
  panel.className = 'panel';
  panel.hidden = true;
  panel.innerHTML = `
    <div class="row">
      <span class="lbl">模式</span>
      <select id="tpMode" data-tip="切换 Claude Mode (最高隐私)、仅代理、普通模式或你的自定义预设">
        <option value="claude">Claude Mode (Private Max)</option>
        <option value="proxy-only">仅代理 (纯转发)</option>
        <option value="standard">普通模式 (DNS + WebRTC)</option>
        <option value="custom">自定义预设</option>
      </select>
    </div>
    <button type="button" class="act-btn" id="tpTest" data-tip="测试当前标签页出口 IP 归属地、Google / GitHub 延迟与 DNS">一键测速</button>
    <div class="res" id="tpRes" hidden></div>
    <div class="row">
      <button type="button" class="ghost-btn" id="tpTheme" data-tip="切换日间 / 夜间皮肤（同步插件弹窗）">日/夜</button>
      <button type="button" class="ghost-btn" id="tpDnsSys" data-tip="打开浏览器安全 DNS 设置页">DNS 设置</button>
      <button type="button" class="ghost-btn" id="tpHide" data-tip="隐藏悬浮窗，可在扩展设置里随时恢复">隐藏</button>
    </div>
  `;

  const pill = document.createElement('div');
  pill.className = 'pill';
  const btnMain = document.createElement('button');
  btnMain.type = 'button';
  btnMain.className = 'btn-main';
  btnMain.setAttribute('data-tip', '点击切换本标签页 FlClash 代理；按住可拖动位置');
  const dot = document.createElement('span');
  dot.className = 'dot';
  const text = document.createElement('span');
  text.textContent = 'VPN 关';
  btnMain.append(dot, text);

  const btnExp = document.createElement('button');
  btnExp.type = 'button';
  btnExp.className = 'btn-exp';
  btnExp.textContent = '▾';
  btnExp.setAttribute('data-tip', '展开模式切换、测速与主题面板');

  const tipEl = document.createElement('div');
  tipEl.className = 'tp-tip';
  tipEl.hidden = true;

  pill.append(btnMain, btnExp);
  wrap.append(panel, pill, tipEl);
  shadow.append(style, wrap);
  document.documentElement.appendChild(host);

  const elMode = panel.querySelector('#tpMode');
  const elTest = panel.querySelector('#tpTest');
  const elRes = panel.querySelector('#tpRes');
  const elTheme = panel.querySelector('#tpTheme');
  const elDnsSys = panel.querySelector('#tpDnsSys');
  const elHide = panel.querySelector('#tpHide');

  function send(msg) {
    return new Promise(resolve => {
      try {
        const res = api.runtime.sendMessage(msg, r => {
          if (api.runtime && api.runtime.lastError) {
            resolve(null);
            return;
          }
          resolve(r);
        });
        if (res && typeof res.then === 'function') res.then(resolve).catch(() => resolve(null));
      } catch {
        resolve(null);
      }
    });
  }

  function clampHostPos() {
    const r = parseInt(host.style.right || '18', 10) || 18;
    const b = parseInt(host.style.bottom || '96', 10) || 96;
    const nextR = Math.max(8, Math.min(Math.max(8, window.innerWidth - 120), r));
    const nextB = Math.max(8, Math.min(Math.max(8, window.innerHeight - 60), b));
    host.style.right = nextR + 'px';
    host.style.bottom = nextB + 'px';
  }

  function render() {
    const s = state.settings || {};
    const show = s.showFloatingWidget !== false;
    const theme = s.theme === 'light' ? 'light' : 'dark';
    wrap.setAttribute('data-theme', theme);
    wrap.classList.toggle('hidden', !show);
    host.style.display = show ? '' : 'none';
    if (show) clampHostPos();
    pill.classList.toggle('on', !!state.proxied);
    text.textContent = state.proxied ? 'VPN 开' : 'VPN 关';
    elTheme.textContent = theme === 'light' ? '夜间 🌙' : '日间 ☀️';
    if (s.activeMode && elMode.querySelector(`option[value="${s.activeMode}"]`)) {
      elMode.value = s.activeMode;
    }
  }

  // 1s hover tooltip inside Shadow DOM
  let tipTimer = null;
  let tipTarget = null;
  function hideTip() {
    if (tipTimer) {
      clearTimeout(tipTimer);
      tipTimer = null;
    }
    tipTarget = null;
    tipEl.classList.remove('show');
    tipEl.hidden = true;
  }
  function showTip(target) {
    if (!target || !target.isConnected) return;
    const msg = target.getAttribute('data-tip');
    if (!msg) return;
    tipEl.textContent = msg;
    tipEl.hidden = false;
    tipEl.classList.remove('show');
    const tr = target.getBoundingClientRect();
    const w = tipEl.offsetWidth || 190;
    const h = tipEl.offsetHeight || 34;
    let left = tr.left + tr.width / 2 - w / 2;
    left = Math.max(8, Math.min(window.innerWidth - w - 8, left));
    let top = tr.top - h - 8;
    if (top < 8) top = tr.bottom + 8;
    tipEl.style.left = Math.round(left) + 'px';
    tipEl.style.top = Math.round(top) + 'px';
    requestAnimationFrame(() => tipEl.classList.add('show'));
  }
  wrap.addEventListener('pointerover', e => {
    const el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (!el || el === tipTarget) return;
    hideTip();
    tipTarget = el;
    tipTimer = setTimeout(() => showTip(tipTarget), 1000);
  });
  wrap.addEventListener('pointerout', e => {
    if (!tipTarget) return;
    const rel = e.relatedTarget;
    if (rel && tipTarget.contains(rel)) return;
    hideTip();
  });
  wrap.addEventListener('pointerdown', hideTip);

  // Drag to reposition without setPointerCapture so child button clicks always fire
  let startX = 0, startY = 0, origRight = 18, origBottom = 96;
  function onDragMove(e) {
    if (!dragging) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) dragMoved = true;
    if (!dragMoved) return;
    const nextR = Math.max(8, Math.min(window.innerWidth - 120, origRight - dx));
    const nextB = Math.max(8, Math.min(window.innerHeight - 60, origBottom - dy));
    host.style.right = nextR + 'px';
    host.style.bottom = nextB + 'px';
  }
  function onDragEnd() {
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    if (!dragging) return;
    dragging = false;
    if (dragMoved) {
      try {
        api.storage.local.set({
          [POS_KEY]: { right: parseInt(host.style.right, 10), bottom: parseInt(host.style.bottom, 10) },
        });
      } catch { /* ignore */ }
      setTimeout(() => { dragMoved = false; }, 0);
    }
  }
  pill.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    dragging = true;
    dragMoved = false;
    startX = e.clientX;
    startY = e.clientY;
    origRight = parseInt(host.style.right || '18', 10) || 18;
    origBottom = parseInt(host.style.bottom || '96', 10) || 96;
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragEnd);
    window.addEventListener('pointercancel', onDragEnd);
  });

  btnMain.addEventListener('click', async () => {
    if (dragMoved) return;
    const res = await send({ type: 'toggle-self-tab' });
    if (res && res.ok) {
      state = { ...state, ...res };
      render();
    } else {
      const prev = text.textContent;
      text.textContent = '请刷新页';
      setTimeout(() => { text.textContent = prev; }, 1500);
    }
  });

  btnExp.addEventListener('click', () => {
    if (dragMoved) return;
    panelOpen = !panelOpen;
    panel.hidden = !panelOpen;
  });

  elMode.addEventListener('change', async () => {
    await send({ type: 'update-settings', patch: { activeMode: elMode.value } });
  });

  elTheme.addEventListener('click', async () => {
    const cur = (state.settings && state.settings.theme) || 'dark';
    const next = cur === 'light' ? 'dark' : 'light';
    state.settings = { ...(state.settings || {}), theme: next };
    render();
    await send({ type: 'update-settings', patch: { theme: next } });
  });

  elTest.addEventListener('click', async () => {
    elTest.disabled = true;
    elTest.textContent = '测速中…';
    elRes.hidden = false;
    elRes.textContent = '请求中…';
    const r = await send({ type: 'test-connectivity' });
    elTest.disabled = false;
    elTest.textContent = '一键测速';
    if (!r || !r.ok || !r.results) {
      elRes.textContent = '测试失败';
      return;
    }
    const { exitIp, google, github, dns } = r.results;
    elRes.textContent = [
      `出口IP: ${exitIp.ok ? `${exitIp.ip}${exitIp.loc ? ' (' + exitIp.loc + ')' : ''} · ${exitIp.ms}ms` : '失败'}`,
      `Google: ${google.ok ? `${google.ms}ms` : (google.error || '不通')}`,
      `GitHub: ${github.ok ? `${github.ms}ms` : (github.error || '不通')}`,
      `DNS: ${dns.ok ? `${dns.answer} · ${dns.ms}ms` : (dns.error || '不通')}`,
    ].join('\n');
  });

  elDnsSys.addEventListener('click', () => { send({ type: 'open-dns-settings' }); });
  elHide.addEventListener('click', async () => {
    const r = await send({ type: 'update-settings', patch: { showFloatingWidget: false } });
    if (!r || !r.ok) {
      panelOpen = false;
      panel.hidden = true;
      const prev = text.textContent;
      text.textContent = '请刷新页';
      setTimeout(() => { text.textContent = prev; }, 1500);
      return;
    }
    panelOpen = false;
    panel.hidden = true;
    state.settings = { ...(state.settings || {}), showFloatingWidget: false };
    render();
  });

  function onRuntimeMsg(msg) {
    if (msg && msg.type === 'tab-state') {
      state = { ...state, ...msg };
      render();
    }
  }
  api.runtime.onMessage.addListener(onRuntimeMsg);

  function onStorageChanged(changes, area) {
    if (area !== 'local' || !changes || !changes[SETTINGS_KEY] || !changes[SETTINGS_KEY].newValue) return;
    state.settings = { ...(state.settings || {}), ...changes[SETTINGS_KEY].newValue };
    render();
  }
  if (api.storage && api.storage.onChanged) {
    api.storage.onChanged.addListener(onStorageChanged);
  }

  window.__tabProxyWidgetCleanup = () => {
    hideTip();
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragEnd);
    window.removeEventListener('pointercancel', onDragEnd);
    try { api.runtime.onMessage.removeListener(onRuntimeMsg); } catch { /* ignore */ }
    try {
      if (api.storage && api.storage.onChanged) {
        api.storage.onChanged.removeListener(onStorageChanged);
      }
    } catch { /* ignore */ }
    host.remove();
  };

  (async function boot() {
    try {
      const saved = await api.storage.local.get([POS_KEY, SETTINGS_KEY]);
      if (saved && saved[POS_KEY]) {
        if (saved[POS_KEY].right) host.style.right = saved[POS_KEY].right + 'px';
        if (saved[POS_KEY].bottom) host.style.bottom = saved[POS_KEY].bottom + 'px';
      }
      if (saved && saved[SETTINGS_KEY]) {
        state.settings = { ...(state.settings || {}), ...saved[SETTINGS_KEY] };
        render();
      }
    } catch { /* defaults */ }
    const res = await send({ type: 'get-tab-widget-state' });
    if (res && res.ok) {
      state = { ...state, ...res };
      render();
    }
  })();
})();
