// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 PhyJason (https://github.com/PhyJason/TabProxy)

const api = typeof browser !== 'undefined' ? browser : chrome;

const MODE_LABELS = {
  claude: 'Claude Mode',
  'proxy-only': '仅代理',
  standard: '普通模式',
  custom: '自定义',
};

const els = {
  viewHome: document.getElementById('viewHome'),
  viewSettings: document.getElementById('viewSettings'),
  btnTheme: document.getElementById('btnTheme'),
  btnOpenSettings: document.getElementById('btnOpenSettings'),
  btnBackHome: document.getElementById('btnBackHome'),
  heroCard: document.getElementById('heroCard'),
  statusDot: document.getElementById('statusDot'),
  currentHost: document.getElementById('currentHost'),
  btnToggle: document.getElementById('btnToggle'),
  modeBadge: document.getElementById('modeBadge'),
  modeGrid: document.getElementById('modeGrid'),
  customSub: document.getElementById('customSub'),
  btnEditCustom: document.getElementById('btnEditCustom'),
  btnTestConn: document.getElementById('btnTestConn'),
  testGrid: document.getElementById('testGrid'),
  resIp: document.getElementById('resIp'),
  resGoogle: document.getElementById('resGoogle'),
  resGithub: document.getElementById('resGithub'),
  resDns: document.getElementById('resDns'),
  tabsTitle: document.getElementById('tabsTitle'),
  btnClearAll: document.getElementById('btnClearAll'),
  tabsPreview: document.getElementById('tabsPreview'),
  tabsCollapse: document.getElementById('tabsCollapse'),
  tabsOverflow: document.getElementById('tabsOverflow'),
  btnTabsToggle: document.getElementById('btnTabsToggle'),
  tabsToggleText: document.getElementById('tabsToggleText'),
  customSaveHint: document.getElementById('customSaveHint'),
  btnApplyCustom: document.getElementById('btnApplyCustom'),
  btnResetCustom: document.getElementById('btnResetCustom'),
  cScheme: document.getElementById('cScheme'),
  cTz: document.getElementById('cTz'),
  cDns: document.getElementById('cDns'),
  customDohRow: document.getElementById('customDohRow'),
  inpCustomDoh: document.getElementById('inpCustomDoh'),
  btnSaveDoh: document.getElementById('btnSaveDoh'),
  cWebRtc: document.getElementById('cWebRtc'),
  cSpoofTz: document.getElementById('cSpoofTz'),
  cSpoofLocale: document.getElementById('cSpoofLocale'),
  cSpoofFonts: document.getElementById('cSpoofFonts'),
  btnBrowserDns: document.getElementById('btnBrowserDns'),
  btnCopyClashDns: document.getElementById('btnCopyClashDns'),
  chkFloat: document.getElementById('chkFloat'),
  chkInherit: document.getElementById('chkInherit'),
  chkSub: document.getElementById('chkSub'),
  chkReload: document.getElementById('chkReload'),
  inpHost: document.getElementById('inpHost'),
  inpPort: document.getElementById('inpPort'),
  btnSaveEp: document.getElementById('btnSaveEp'),
  tpTooltip: document.getElementById('tpTooltip'),
};

let currentState = null;
let tabsExpanded = false;
let hintTimer = null;

function send(msg) {
  return new Promise(resolve => {
    let settled = false;
    const done = val => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    };
    const timeoutMs = msg && msg.type === 'test-connectivity' ? 9000 : 4000;
    const timer = setTimeout(() => done(null), timeoutMs);
    try {
      const res = api.runtime.sendMessage(msg, r => {
        if (api.runtime && api.runtime.lastError) {
          done(null);
          return;
        }
        done(r);
      });
      if (res && typeof res.then === 'function') res.then(done).catch(() => done(null));
    } catch {
      done(null);
    }
  });
}

function hostFromUrl(url) {
  try {
    const u = new URL(url);
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.hostname : u.protocol.replace(':', '');
  } catch {
    return url || '新标签页';
  }
}

function setCell(el, text, cls) {
  el.textContent = text;
  el.className = 'mono' + (cls ? ' ' + cls : '');
}

function switchPage(page) {
  hideTooltip();
  const showSettings = page === 'settings';
  els.viewHome.hidden = showSettings;
  els.viewSettings.hidden = !showSettings;
}

function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  els.btnTheme.textContent = next === 'light' ? '☀️' : '🌙';
}

function buildTabRow(item) {
  const row = document.createElement('div');
  row.className = 'tab-item';

  const meta = document.createElement('div');
  meta.className = 'tab-meta';
  const title = document.createElement('div');
  title.className = 'tab-title';
  title.textContent = (item.parentTabId ? '↳ ' : '') + (item.title || hostFromUrl(item.url));
  const hosts = document.createElement('div');
  hosts.className = 'tab-hosts mono';
  hosts.textContent = item.hosts && item.hosts.length ? item.hosts.join(', ') : hostFromUrl(item.url);
  meta.append(title, hosts);

  const off = document.createElement('button');
  off.type = 'button';
  off.className = 'tab-off';
  off.textContent = '关闭';
  off.addEventListener('click', async () => {
    await send({ type: 'disable-tab', tabId: item.tabId });
    await load();
  });

  row.append(meta, off);
  return row;
}

function renderTabs(list) {
  els.tabsTitle.textContent = `已代理 (${list.length})`;
  els.btnClearAll.hidden = list.length === 0;

  if (!list.length) {
    tabsExpanded = false;
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = '暂无代理标签页（当前直连）';
    els.tabsPreview.replaceChildren(empty);
    els.tabsOverflow.replaceChildren();
    els.tabsCollapse.classList.remove('open');
    els.btnTabsToggle.hidden = true;
    return;
  }

  const headItems = list.slice(0, 2);
  const restItems = list.slice(2);

  const headFrag = document.createDocumentFragment();
  for (const item of headItems) headFrag.appendChild(buildTabRow(item));
  els.tabsPreview.replaceChildren(headFrag);

  if (!restItems.length) {
    tabsExpanded = false;
    els.tabsOverflow.replaceChildren();
    els.tabsCollapse.classList.remove('open');
    els.btnTabsToggle.hidden = true;
    return;
  }

  const restFrag = document.createDocumentFragment();
  for (const item of restItems) restFrag.appendChild(buildTabRow(item));
  els.tabsOverflow.replaceChildren(restFrag);

  els.btnTabsToggle.hidden = false;
  els.tabsCollapse.classList.toggle('open', tabsExpanded);
  els.btnTabsToggle.classList.toggle('open', tabsExpanded);
  els.tabsToggleText.textContent = tabsExpanded ? '收起其余标签页' : `展开其余 ${restItems.length} 个标签页`;
}

function render(st) {
  if (!st || !st.ok) return;
  currentState = st;
  const s = st.settings || {};

  applyTheme(s.theme);

  const tab = st.activeTab;
  const isHttp = tab && /^https?:/i.test(tab.url || '');
  els.currentHost.textContent = tab ? (hostFromUrl(tab.url) + (isHttp ? '' : ' (访问网页时生效)')) : '无活动标签页';
  els.heroCard.classList.toggle('on', !!st.isCurrentProxied);
  els.btnToggle.disabled = !tab;
  els.btnToggle.textContent = st.isCurrentProxied ? '已开启本标签页 VPN · 点击关闭' : '开启本标签页走 FlClash 代理';

  const mode = s.activeMode || 'claude';
  els.modeBadge.textContent = MODE_LABELS[mode] || 'Claude Mode';
  for (const card of els.modeGrid.querySelectorAll('.mode-card')) {
    card.classList.toggle('active', card.dataset.mode === mode);
  }
  els.customSub.textContent = st.customSummary || '未配置 · 点✎设';
  els.btnApplyCustom.hidden = mode === 'custom';

  const cp = s.customProfile || {};
  els.cScheme.value = cp.proxyScheme === 'http' ? 'http' : 'socks5';
  els.cTz.value = cp.tzPreset !== undefined ? cp.tzPreset : '';
  els.cDns.value = cp.dnsPreset !== undefined ? cp.dnsPreset : '';
  els.customDohRow.hidden = els.cDns.value !== 'custom';
  els.inpCustomDoh.value = cp.customDoh || '';
  els.cWebRtc.checked = !!cp.blockWebRTC;
  els.cSpoofTz.checked = !!cp.spoofTimezone;
  els.cSpoofLocale.checked = !!cp.spoofLocale;
  els.cSpoofFonts.checked = !!cp.spoofFonts;

  els.chkFloat.checked = s.showFloatingWidget !== false;
  els.chkInherit.checked = !!s.inheritChildren;
  els.chkSub.checked = !!s.captureSubresources;
  els.chkReload.checked = !!s.reloadOnToggle;
  els.inpHost.value = s.proxyHost || '127.0.0.1';
  els.inpPort.value = String(s.proxyPort || 7890);

  renderTabs(st.proxiedTabs || []);
}

async function load() {
  const st = await send({ type: 'get-state' });
  if (!st || !st.ok) {
    els.currentHost.textContent = '扩展后台未响应';
    els.btnToggle.disabled = false;
    els.btnToggle.textContent = '点击重试连接后台';
    return;
  }
  render(st);
}

function flashCustomSaved() {
  if (hintTimer) clearTimeout(hintTimer);
  els.customSaveHint.textContent = '已自动保存 ✓';
  els.customSaveHint.classList.add('saved');
  hintTimer = setTimeout(() => {
    els.customSaveHint.textContent = '切模式不丢失';
    els.customSaveHint.classList.remove('saved');
  }, 1200);
}

async function patchCustom(patch) {
  await send({ type: 'update-settings', patch: { customProfile: patch } });
  flashCustomSaved();
  await load();
}

// 1s custom hover tooltip
let tipTimer = null;
let tipTarget = null;

function hideTooltip() {
  if (tipTimer) {
    clearTimeout(tipTimer);
    tipTimer = null;
  }
  tipTarget = null;
  els.tpTooltip.classList.remove('show');
  els.tpTooltip.hidden = true;
}

function showTooltip(target) {
  if (!target || !target.isConnected) return;
  const text = target.getAttribute('data-tip');
  if (!text) return;
  const tip = els.tpTooltip;
  tip.textContent = text;
  tip.hidden = false;
  tip.classList.remove('show');

  const tr = target.getBoundingClientRect();
  const vw = window.innerWidth;
  const w = tip.offsetWidth || 200;
  const h = tip.offsetHeight || 36;
  let left = tr.left + tr.width / 2 - w / 2;
  left = Math.max(8, Math.min(vw - w - 8, left));
  let top = tr.top - h - 8;
  if (top < 8) top = tr.bottom + 8;

  tip.style.left = Math.round(left) + 'px';
  tip.style.top = Math.round(top) + 'px';
  requestAnimationFrame(() => tip.classList.add('show'));
}

document.addEventListener('pointerover', e => {
  const el = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
  if (!el || el === tipTarget) return;
  hideTooltip();
  tipTarget = el;
  tipTimer = setTimeout(() => showTooltip(tipTarget), 1000);
});
document.addEventListener('pointerout', e => {
  if (!tipTarget) return;
  const rel = e.relatedTarget;
  if (rel && tipTarget.contains(rel)) return;
  const next = rel && rel.closest ? rel.closest('[data-tip]') : null;
  if (next && next === tipTarget) return;
  hideTooltip();
});
document.addEventListener('pointerdown', hideTooltip);
document.addEventListener('scroll', hideTooltip, true);

// Navigation & Theme
els.btnTheme.addEventListener('click', async () => {
  const cur = (currentState && currentState.settings && currentState.settings.theme) || 'dark';
  const next = cur === 'light' ? 'dark' : 'light';
  applyTheme(next);
  await send({ type: 'update-settings', patch: { theme: next } });
  await load();
});

els.btnOpenSettings.addEventListener('click', () => switchPage('settings'));
els.btnBackHome.addEventListener('click', () => switchPage('home'));
els.btnEditCustom.addEventListener('click', e => {
  e.stopPropagation();
  switchPage('settings');
});

// VPN Toggle & Mode Cards
els.btnToggle.addEventListener('click', async () => {
  if (!currentState) {
    await load();
    return;
  }
  if (!currentState.activeTab) return;
  await send({
    type: 'toggle-tab',
    tabId: currentState.activeTab.id,
    url: currentState.activeTab.url || '',
  });
  await load();
});

els.modeGrid.addEventListener('click', async e => {
  const card = e.target && e.target.closest ? e.target.closest('.mode-card') : null;
  if (!card) return;
  const mode = card.dataset.mode;
  if (!mode) return;
  await send({ type: 'update-settings', patch: { activeMode: mode } });
  await load();
});

// Connectivity Test
els.btnTestConn.addEventListener('click', async () => {
  els.btnTestConn.disabled = true;
  els.btnTestConn.textContent = '测速中…';
  setCell(els.resIp, '探测中…', '');
  setCell(els.resGoogle, '探测中…', '');
  setCell(els.resGithub, '探测中…', '');
  setCell(els.resDns, '探测中…', '');

  const r = await send({ type: 'test-connectivity' });
  els.btnTestConn.disabled = false;
  els.btnTestConn.textContent = '测速';
  if (!r || !r.ok || !r.results) {
    setCell(els.resIp, '失败', 'fail');
    return;
  }
  const { exitIp, google, github, dns } = r.results;
  setCell(els.resIp, exitIp.ok ? `${exitIp.ip}${exitIp.loc ? '·' + exitIp.loc : ''}` : (exitIp.error || '失败'), exitIp.ok ? 'ok' : 'fail');
  setCell(els.resGoogle, google.ok ? `${google.ms}ms` : (google.error || '不通'), google.ok ? 'ok' : 'fail');
  setCell(els.resGithub, github.ok ? `${github.ms}ms` : (github.error || '不通'), github.ok ? 'ok' : 'fail');
  setCell(els.resDns, dns.ok ? `${dns.ms}ms` : (dns.error || '不通'), dns.ok ? 'ok' : 'fail');
});

// Proxied Tabs Fold & Clear
els.btnTabsToggle.addEventListener('click', () => {
  tabsExpanded = !tabsExpanded;
  if (currentState) renderTabs(currentState.proxiedTabs || []);
});

els.btnClearAll.addEventListener('click', async () => {
  await send({ type: 'clear-all' });
  await load();
});

// Page 2: Custom Profile Controls
els.cScheme.addEventListener('change', () => patchCustom({ proxyScheme: els.cScheme.value }));
els.cTz.addEventListener('change', () => patchCustom({ tzPreset: els.cTz.value }));
els.cDns.addEventListener('change', () => {
  els.customDohRow.hidden = els.cDns.value !== 'custom';
  patchCustom({ dnsPreset: els.cDns.value });
});
els.btnSaveDoh.addEventListener('click', async () => {
  await patchCustom({ dnsPreset: 'custom', customDoh: els.inpCustomDoh.value.trim() });
  els.btnSaveDoh.textContent = '已写';
  setTimeout(() => { els.btnSaveDoh.textContent = '写入'; }, 1000);
});

for (const [el, key] of [
  [els.cWebRtc, 'blockWebRTC'],
  [els.cSpoofTz, 'spoofTimezone'],
  [els.cSpoofLocale, 'spoofLocale'],
  [els.cSpoofFonts, 'spoofFonts'],
]) {
  el.addEventListener('change', () => patchCustom({ [key]: el.checked }));
}

els.btnApplyCustom.addEventListener('click', async () => {
  await send({ type: 'update-settings', patch: { activeMode: 'custom' } });
  await load();
  switchPage('home');
});

els.btnResetCustom.addEventListener('click', async () => {
  await send({ type: 'update-settings', patch: { resetCustomProfile: true } });
  flashCustomSaved();
  await load();
});

els.btnBrowserDns.addEventListener('click', async () => {
  if (currentState && currentState.dohTemplate) {
    try { await navigator.clipboard.writeText(currentState.dohTemplate); } catch { /* ignore */ }
  }
  await send({ type: 'open-dns-settings' });
});

els.btnCopyClashDns.addEventListener('click', async () => {
  if (currentState && currentState.flclashDnsYaml) {
    try {
      await navigator.clipboard.writeText(currentState.flclashDnsYaml);
      els.btnCopyClashDns.textContent = '已复制 ✓';
      setTimeout(() => { els.btnCopyClashDns.textContent = '复制 YAML'; }, 1400);
    } catch { /* ignore */ }
  }
});

// Page 2: General Settings
for (const [el, key] of [
  [els.chkFloat, 'showFloatingWidget'],
  [els.chkInherit, 'inheritChildren'],
  [els.chkSub, 'captureSubresources'],
  [els.chkReload, 'reloadOnToggle'],
]) {
  el.addEventListener('change', async () => {
    await send({ type: 'update-settings', patch: { [key]: el.checked } });
    await load();
  });
}

els.btnSaveEp.addEventListener('click', async () => {
  await send({
    type: 'update-settings',
    patch: {
      proxyHost: els.inpHost.value.trim() || '127.0.0.1',
      proxyPort: Number(els.inpPort.value) || 7890,
    },
  });
  els.btnSaveEp.textContent = '已保存';
  setTimeout(() => { els.btnSaveEp.textContent = '保存'; }, 1000);
  await load();
});

load();
