// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 PhyJason (https://github.com/PhyJason/TabProxy)

importScripts('core.js');

const {
  TabProxyEngine,
  getDnsPresetInfo,
  buildFlClashDnsYaml,
  resolveTimezoneForCountry,
  applyPageSpoof,
  extractHost,
  getBaseDomain,
} = self.TabProxyCore;
const engine = new TabProxyEngine();

const SETTINGS_KEY = 'tabproxy.settings';
const SESSION_KEY = 'tabproxy.session';
const SPOOF_SCRIPT_ID = 'tabproxy-spoof-main';

let syncTimer = null;
let readyPromise = null;
let spoofSyncChain = Promise.resolve();
let detectingTz = null;

async function getActiveTabInfo() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab) return tab;
    const [fallback] = await chrome.tabs.query({ active: true, currentWindow: true });
    return fallback || null;
  } catch {
    return null;
  }
}

async function ensureReady() {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    try {
      const local = await chrome.storage.local.get(SETTINGS_KEY);
      if (local && local[SETTINGS_KEY]) {
        engine.updateSettings(local[SETTINGS_KEY]);
      }
      const sess = await chrome.storage.session.get(SESSION_KEY);
      if (sess && sess[SESSION_KEY]) {
        engine.restore({ ...sess[SESSION_KEY], ...(local && local[SETTINGS_KEY] ? local[SETTINGS_KEY] : {}) });
      }
      const openTabs = await chrome.tabs.query({});
      const validIds = new Set(openTabs.map(t => t.id).filter(Number.isInteger));
      engine.pruneTabs(validIds);
      await persistSession();
      await applyProxySettings();
      await refreshAllBadges(openTabs);
    } catch (err) {
      console.error('TabProxy init error:', err);
    }
  })();
  readyPromise.then(() => {
    setTimeout(() => { broadcastAllWidgets(true).catch(() => {}); }, 0);
  });
  return readyPromise;
}

async function persistSettings() {
  await chrome.storage.local.set({
    [SETTINGS_KEY]: {
      proxyHost: engine.proxyHost,
      proxyPort: engine.proxyPort,
      theme: engine.theme,
      activeMode: engine.activeMode,
      customProfile: { ...engine.customProfile },
      proxyScheme: engine.proxyScheme,
      dnsPreset: engine.dnsPreset,
      customDoh: engine.customDoh,
      blockWebRTC: engine.blockWebRTC,
      spoofTimezone: engine.spoofTimezone,
      tzPreset: engine.tzPreset,
      detectedTz: engine.detectedTz,
      spoofLocale: engine.spoofLocale,
      spoofLocaleCode: engine.spoofLocaleCode,
      spoofFonts: engine.spoofFonts,
      showFloatingWidget: engine.showFloatingWidget,
      inheritChildren: engine.inheritChildren,
      captureSubresources: engine.captureSubresources,
      reloadOnToggle: engine.reloadOnToggle,
    },
  });
}

async function persistSession() {
  await chrome.storage.session.set({
    [SESSION_KEY]: {
      tabs: engine.getProxiedTabs(),
    },
  });
}

function syncSpoofContentScripts() {
  if (!chrome.scripting || !chrome.scripting.registerContentScripts) return spoofSyncChain;
  spoofSyncChain = spoofSyncChain.then(async () => {
    try {
      await chrome.scripting.unregisterContentScripts({ ids: [SPOOF_SCRIPT_ID] });
    } catch { /* not registered yet */ }

    const anySpoof = engine.spoofTimezone || engine.spoofLocale || engine.spoofFonts;
    if (engine.proxiedCount() <= 0 || !anySpoof) return;

    const matches = [];
    for (const d of engine.getActiveBaseDomains()) {
      if (!d || d.includes(':')) continue;
      matches.push(`*://${d}/*`, `*://*.${d}/*`);
    }
    if (!matches.length) return;

    try {
      await chrome.scripting.registerContentScripts([{
        id: SPOOF_SCRIPT_ID,
        js: ['src/spoof-main.js'],
        matches,
        runAt: 'document_start',
        world: 'MAIN',
        allFrames: true,
        persistAcrossSessions: false,
      }]);
    } catch (err) {
      console.warn('registerContentScripts skipped:', err && err.message ? err.message : err);
    }
  }).catch(() => {});
  return spoofSyncChain;
}

async function injectSpoofIntoTab(tabId) {
  if (!chrome.scripting || !chrome.scripting.executeScript) return;
  if (!Number.isInteger(tabId) || tabId < 0) return;
  const cfg = engine.getSpoofConfig(tabId);
  if (!cfg) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      injectImmediately: true,
      func: applyPageSpoof,
      args: [cfg],
    });
  } catch { /* restricted or unloading tab */ }
}

async function clearSpoofStorageInTab(tabId) {
  if (!chrome.scripting || !chrome.scripting.executeScript) return;
  if (!Number.isInteger(tabId) || tabId < 0) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      world: 'MAIN',
      injectImmediately: true,
      func: () => {
        try {
          if (typeof sessionStorage !== 'undefined' && sessionStorage) {
            sessionStorage.removeItem('__tp_spoof_v2');
          }
        } catch { /* ignore */ }
        globalThis.__tabProxySpoofCfg = null;
      },
    });
  } catch { /* restricted or unloading tab */ }
}

async function syncSpoofIntoActiveTabs() {
  const tabs = engine.getProxiedTabs();
  await Promise.all(tabs.map(t => (
    engine.getSpoofConfig(t.tabId) ? injectSpoofIntoTab(t.tabId) : clearSpoofStorageInTab(t.tabId)
  )));
}

async function applyWebRtcProtection(activeTabId) {
  if (!chrome.privacy || !chrome.privacy.network || !chrome.privacy.network.webRTCIPHandlingPolicy) return;
  try {
    const policy = engine.getWebRtcPolicy(activeTabId);
    if (policy) {
      await chrome.privacy.network.webRTCIPHandlingPolicy.set({ value: policy, scope: 'regular' });
    } else {
      await chrome.privacy.network.webRTCIPHandlingPolicy.clear({ scope: 'regular' });
    }
  } catch (err) {
    console.warn('WebRTC policy update skipped:', err && err.message ? err.message : err);
  }
}

async function applyProxySettings() {
  const active = await getActiveTabInfo();
  const activeId = active ? active.id : null;
  const value = engine.buildProxyConfig(activeId, active ? (active.url || '') : '');
  if (!value) {
    await chrome.proxy.settings.clear({ scope: 'regular' });
  } else {
    await chrome.proxy.settings.set({ value, scope: 'regular' });
  }
  await applyWebRtcProtection(activeId);
  await syncSpoofContentScripts();
}

function scheduleSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(async () => {
    syncTimer = null;
    await persistSession();
    await applyProxySettings();
  }, 80);
}

async function syncNow() {
  if (syncTimer) {
    clearTimeout(syncTimer);
    syncTimer = null;
  }
  await persistSession();
  await applyProxySettings();
}

function widgetPayloadForTab(tabId) {
  return {
    type: 'tab-state',
    proxied: engine.isProxied(tabId),
    proxiedCount: engine.proxiedCount(),
    effectiveTimeZone: engine.getEffectiveTimezone(),
    customSummary: engine.getCustomSummary(),
    settings: {
      proxyHost: engine.proxyHost,
      proxyPort: engine.proxyPort,
      theme: engine.theme,
      activeMode: engine.activeMode,
      customProfile: { ...engine.customProfile },
      proxyScheme: engine.proxyScheme,
      dnsPreset: engine.dnsPreset,
      customDoh: engine.customDoh,
      blockWebRTC: engine.blockWebRTC,
      spoofTimezone: engine.spoofTimezone,
      tzPreset: engine.tzPreset,
      detectedTz: engine.detectedTz,
      spoofLocale: engine.spoofLocale,
      spoofLocaleCode: engine.spoofLocaleCode,
      spoofFonts: engine.spoofFonts,
      showFloatingWidget: engine.showFloatingWidget,
    },
  };
}

async function pushWidgetState(tabId, tabUrl = '', allowInject = false) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  try {
    await chrome.tabs.sendMessage(tabId, widgetPayloadForTab(tabId));
  } catch {
    if (!allowInject || !engine.showFloatingWidget || !chrome.scripting || !chrome.scripting.executeScript) return;
    let url = tabUrl;
    if (!url) {
      try {
        const info = await chrome.tabs.get(tabId);
        if (!info || info.discarded || info.status === 'unloaded') return;
        url = info.url || '';
      } catch {
        url = '';
      }
    }
    if (!/^https?:/i.test(url)) return;
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        files: ['src/content.js'],
      });
    } catch {
      /* restricted or closed tab */
    }
  }
}

async function broadcastAllWidgets(allowInject = false) {
  try {
    const all = await chrome.tabs.query({});
    await Promise.all(all.map(t => {
      if (!t || t.discarded || t.status === 'unloaded' || !/^https?:/i.test(t.url || '')) return Promise.resolve();
      const canInject = allowInject && (t.active || t.status === 'complete');
      return pushWidgetState(t.id, t.url || '', canInject);
    }));
  } catch { /* ignore */ }
}

async function updateTabBadge(tabId) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  try {
    const on = engine.isProxied(tabId);
    await chrome.action.setBadgeText({ tabId, text: on ? 'ON' : '' });
    if (on) {
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#16a34a' });
    }
  } catch {
    /* tab may already be closed */
  }
}

async function refreshAllBadges(tabsList) {
  const list = tabsList || (await chrome.tabs.query({}));
  await Promise.all(list.map(t => updateTabBadge(t.id)));
}

async function autoDetectExitTimezone() {
  if (detectingTz) return detectingTz;
  detectingTz = (async () => {
    try {
      const traceRes = await timedFetch('https://1.1.1.1/cdn-cgi/trace', {}, 3000);
      if (traceRes.ok && traceRes.resp) {
        const txt = await traceRes.resp.text();
        const locM = txt.match(/^loc=(.+)$/m);
        if (locM && locM[1]) {
          const nextTz = resolveTimezoneForCountry(locM[1].trim(), 'Asia/Tokyo');
          if (nextTz && nextTz !== engine.detectedTz) {
            engine.updateSettings({ detectedTz: nextTz });
            await persistSettings();
            syncSpoofIntoActiveTabs().catch(() => {});
            broadcastAllWidgets(false).catch(() => {});
          }
        }
      }
    } catch { /* ignore */ } finally {
      detectingTz = null;
    }
  })();
  return detectingTz;
}

async function handleToggleTab(tabId, url) {
  await ensureReady();
  const res = engine.toggleTab(tabId, url);
  await syncNow();
  await updateTabBadge(tabId);
  if (res.enabled) {
    if (engine.tzPreset === 'auto' && !engine.detectedTz) {
      autoDetectExitTimezone().catch(() => {});
    }
    await injectSpoofIntoTab(tabId);
  } else {
    clearSpoofStorageInTab(tabId).catch(() => {});
  }
  pushWidgetState(tabId, url, true).catch(() => {});
  if (engine.reloadOnToggle && url && /^https?:/i.test(url)) {
    try { await chrome.tabs.reload(tabId); } catch { /* ignore */ }
  }
  return res;
}

async function timedFetch(url, options = {}, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const resp = await fetch(url, { ...options, signal: ctrl.signal, cache: 'no-store' });
    const ms = Date.now() - t0;
    return { ok: resp.ok || resp.status === 204, status: resp.status, ms, resp };
  } catch (err) {
    return { ok: false, status: 0, ms: Date.now() - t0, error: err && err.name === 'AbortError' ? '超时' : (err ? err.message : '失败') };
  } finally {
    clearTimeout(timer);
  }
}

async function runConnectivityTest() {
  const dnsInfo = getDnsPresetInfo(engine.dnsPreset, engine.customDoh);
  const dohSep = dnsInfo.dohUrl.includes('?') ? '&' : '?';
  const dohQueryUrl = `${dnsInfo.dohUrl}${dohSep}name=google.com&type=A`;

  const [traceRes, googleRes, githubRes, dnsRes] = await Promise.all([
    timedFetch('https://1.1.1.1/cdn-cgi/trace'),
    timedFetch('https://www.google.com/generate_204'),
    timedFetch('https://github.com/favicon.ico', { method: 'HEAD' }),
    timedFetch(dohQueryUrl, { headers: { Accept: 'application/dns-json' } }),
  ]);

  let exitIp = { ok: false, ip: '', loc: '', ms: traceRes.ms, error: traceRes.error || '' };
  if (traceRes.ok && traceRes.resp) {
    try {
      const txt = await traceRes.resp.text();
      const ipM = txt.match(/^ip=(.+)$/m);
      const locM = txt.match(/^loc=(.+)$/m);
      if (ipM) {
        const loc = locM ? locM[1].trim() : '';
        exitIp = { ok: true, ip: ipM[1].trim(), loc, ms: traceRes.ms };
        if (loc) {
          const nextTz = resolveTimezoneForCountry(loc, 'Asia/Tokyo');
          if (nextTz !== engine.detectedTz) {
            engine.updateSettings({ detectedTz: nextTz });
            await persistSettings();
            syncSpoofIntoActiveTabs().catch(() => {});
            broadcastAllWidgets(false).catch(() => {});
          }
        }
      }
    } catch { /* fallback below */ }
  }
  if (!exitIp.ok) {
    const ipify = await timedFetch('https://api.ipify.org?format=json');
    if (ipify.ok && ipify.resp) {
      try {
        const j = await ipify.resp.json();
        exitIp = { ok: true, ip: j.ip || '', loc: '', ms: ipify.ms };
      } catch { /* ignore */ }
    }
  }

  let dnsOut = { ok: false, label: dnsInfo.label, ms: dnsRes.ms, answer: '', error: dnsRes.error || '' };
  if (dnsRes.ok && dnsRes.resp) {
    try {
      const j = await dnsRes.resp.json();
      const ans = Array.isArray(j.Answer) ? j.Answer.map(a => a.data).filter(Boolean) : [];
      dnsOut = { ok: j.Status === 0 || ans.length > 0, label: dnsInfo.label, ms: dnsRes.ms, answer: ans[0] || `Status ${j.Status}` };
    } catch {
      dnsOut = { ok: true, label: dnsInfo.label, ms: dnsRes.ms, answer: `HTTP ${dnsRes.status}` };
    }
  }

  return {
    exitIp,
    google: { ok: googleRes.ok, ms: googleRes.ms, status: googleRes.status, error: googleRes.error || '' },
    github: { ok: githubRes.ok, ms: githubRes.ms, status: githubRes.status, error: githubRes.error || '' },
    dns: dnsOut,
  };
}

// Active tab switching updates fixed_servers <-> PAC immediately
chrome.tabs.onActivated.addListener(async activeInfo => {
  await ensureReady();
  await applyProxySettings();
  pushWidgetState(activeInfo.tabId, '', true).catch(() => {});
});

chrome.windows.onFocusChanged.addListener(async windowId => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  await ensureReady();
  await applyProxySettings();
});

// Child tab inheritance (Ctrl+click, window.open, target="_blank")
chrome.webNavigation.onCreatedNavigationTarget.addListener(async details => {
  await ensureReady();
  if (engine.inheritChildTab(details.sourceTabId, details.tabId, details.url || '')) {
    await syncNow();
    await updateTabBadge(details.tabId);
    await pushWidgetState(details.tabId);
  }
});

chrome.tabs.onCreated.addListener(async tab => {
  await ensureReady();
  if (Number.isInteger(tab.openerTabId) && Number.isInteger(tab.id)) {
    const initialUrl = tab.pendingUrl || tab.url || '';
    if (engine.inheritChildTab(tab.openerTabId, tab.id, initialUrl)) {
      await syncNow();
      await updateTabBadge(tab.id);
      await pushWidgetState(tab.id);
    }
  }
});

chrome.webNavigation.onBeforeNavigate.addListener(async details => {
  if (details.frameId !== 0) return;
  await ensureReady();
  if (engine.recordRequest(details.tabId, details.url, true)) {
    await syncNow();
  }
});

chrome.webNavigation.onCommitted.addListener(async details => {
  if (!/^https?:/i.test(details.url || '')) return;
  await ensureReady();
  if (engine.isProxied(details.tabId)) {
    await injectSpoofIntoTab(details.tabId);
  } else if (details.frameId === 0 && engine.proxiedCount() > 0) {
    const base = getBaseDomain(extractHost(details.url));
    if (base && engine.getActiveBaseDomains().includes(base)) {
      await clearSpoofStorageInTab(details.tabId);
    }
  }
});

chrome.webRequest.onBeforeRequest.addListener(
  details => {
    if (!Number.isInteger(details.tabId) || details.tabId < 0) return;
    if (!engine.isProxied(details.tabId)) return;
    if (engine.recordRequest(details.tabId, details.url, details.type === 'main_frame')) {
      scheduleSync();
    }
  },
  { urls: ['http://*/*', 'https://*/*'] }
);

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  await ensureReady();
  if (changeInfo.url && engine.recordRequest(tabId, changeInfo.url, true)) {
    await syncNow();
  }
  if (changeInfo.status === 'complete' || changeInfo.url) {
    await updateTabBadge(tabId);
    await pushWidgetState(tabId);
  }
});

chrome.tabs.onRemoved.addListener(async tabId => {
  await ensureReady();
  if (engine.removeTab(tabId)) {
    await syncNow();
  }
});

chrome.commands.onCommand.addListener(async command => {
  if (command !== 'toggle-current-tab') return;
  const tab = await getActiveTabInfo();
  if (tab && Number.isInteger(tab.id)) {
    await handleToggleTab(tab.id, tab.url || '');
  }
});

chrome.runtime.onInstalled.addListener(() => { ensureReady(); });
chrome.runtime.onStartup.addListener(() => { ensureReady(); });

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    await ensureReady();
    if (!msg || !msg.type) return { ok: false };

    if (msg.type === 'get-tab-widget-state') {
      const tabId = sender && sender.tab ? sender.tab.id : null;
      return { ok: true, ...widgetPayloadForTab(tabId) };
    }

    if (msg.type === 'toggle-self-tab') {
      const tabId = sender && sender.tab ? sender.tab.id : null;
      const url = sender && sender.tab ? (sender.tab.url || '') : '';
      if (!Number.isInteger(tabId)) return { ok: false };
      const res = await handleToggleTab(tabId, url);
      return { ok: true, ...res, ...widgetPayloadForTab(tabId) };
    }

    if (msg.type === 'get-state') {
      const activeTab = await getActiveTabInfo();
      const allTabs = await chrome.tabs.query({});
      const tabMap = new Map(allTabs.map(t => [t.id, t]));
      const proxiedTabs = engine.getProxiedTabs().map(p => {
        const info = tabMap.get(p.tabId);
        return {
          ...p,
          title: info ? info.title : 'Tab #' + p.tabId,
          url: info ? info.url : p.rootUrl,
        };
      });
      return {
        ok: true,
        engineMode: 'chromium-active-fixed-pac',
        activeTab: activeTab ? { id: activeTab.id, url: activeTab.url || '', title: activeTab.title || '' } : null,
        isCurrentProxied: activeTab ? engine.isProxied(activeTab.id) : false,
        proxiedTabs,
        activeHosts: engine.getActiveHosts(),
        flclashDnsYaml: buildFlClashDnsYaml(engine.dnsPreset, engine.customDoh),
        dohTemplate: getDnsPresetInfo(engine.dnsPreset, engine.customDoh).dohTemplate,
        effectiveTimeZone: engine.getEffectiveTimezone(),
        customSummary: engine.getCustomSummary(),
        settings: {
          proxyHost: engine.proxyHost,
          proxyPort: engine.proxyPort,
          theme: engine.theme,
          activeMode: engine.activeMode,
          customProfile: { ...engine.customProfile },
          proxyScheme: engine.proxyScheme,
          dnsPreset: engine.dnsPreset,
          customDoh: engine.customDoh,
          blockWebRTC: engine.blockWebRTC,
          spoofTimezone: engine.spoofTimezone,
          tzPreset: engine.tzPreset,
          detectedTz: engine.detectedTz,
          spoofLocale: engine.spoofLocale,
          spoofLocaleCode: engine.spoofLocaleCode,
          spoofFonts: engine.spoofFonts,
          showFloatingWidget: engine.showFloatingWidget,
          inheritChildren: engine.inheritChildren,
          captureSubresources: engine.captureSubresources,
          reloadOnToggle: engine.reloadOnToggle,
        },
      };
    }

    if (msg.type === 'toggle-tab') {
      const res = await handleToggleTab(msg.tabId, msg.url || '');
      return { ok: true, ...res };
    }

    if (msg.type === 'disable-tab') {
      const changed = engine.disableTab(msg.tabId);
      await syncNow();
      updateTabBadge(msg.tabId).catch(() => {});
      clearSpoofStorageInTab(msg.tabId).catch(() => {});
      pushWidgetState(msg.tabId).catch(() => {});
      return { ok: true, changed };
    }

    if (msg.type === 'clear-all') {
      const prevIds = engine.getProxiedTabs().map(t => t.tabId);
      const had = engine.clearAll();
      await syncNow();
      refreshAllBadges().catch(() => {});
      Promise.all(prevIds.map(id => clearSpoofStorageInTab(id))).catch(() => {});
      broadcastAllWidgets(false).catch(() => {});
      return { ok: true, had };
    }

    if (msg.type === 'update-settings') {
      const patch = msg.patch || {};
      engine.updateSettings(patch);
      await persistSettings();
      await syncNow();
      syncSpoofIntoActiveTabs().catch(() => {});
      broadcastAllWidgets(!!engine.showFloatingWidget).catch(() => {});
      return { ok: true };
    }

    if (msg.type === 'test-connectivity') {
      const results = await runConnectivityTest();
      return { ok: true, results };
    }

    if (msg.type === 'open-dns-settings') {
      const isEdge = typeof navigator !== 'undefined' && /Edg\//.test(navigator.userAgent || '');
      const url = isEdge ? 'edge://settings/privacy/security' : 'chrome://settings/security';
      await chrome.tabs.create({ url });
      return { ok: true, url };
    }

    return { ok: false };
  })().then(sendResponse).catch(err => sendResponse({ ok: false, error: err.message }));
  return true;
});

ensureReady();
