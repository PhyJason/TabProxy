// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 PhyJason (https://github.com/PhyJason/TabProxy)

/* Firefox MV2 Edition — Strict per-tabId routing via browser.proxy.onRequest */
const { TabProxyEngine, extractHost, isLocalOrPrivateHost } = globalThis.TabProxyCore;
const engine = new TabProxyEngine();

const SETTINGS_KEY = 'tabproxy.settings';

async function applyWebRtcProtection() {
  if (!browser.privacy || !browser.privacy.network || !browser.privacy.network.webRTCIPHandlingPolicy) return;
  try {
    const policy = engine.getWebRtcPolicy(null);
    if (policy) {
      await browser.privacy.network.webRTCIPHandlingPolicy.set({ value: policy });
    } else {
      await browser.privacy.network.webRTCIPHandlingPolicy.clear({});
    }
  } catch { /* ignore */ }
}

async function init() {
  try {
    const res = await browser.storage.local.get(SETTINGS_KEY);
    if (res && res[SETTINGS_KEY]) engine.updateSettings(res[SETTINGS_KEY]);
  } catch { /* defaults */ }
  await applyWebRtcProtection();
}

async function updateTabBadge(tabId) {
  if (!Number.isInteger(tabId) || tabId < 0) return;
  try {
    const on = engine.isProxied(tabId);
    await browser.browserAction.setBadgeText({ tabId, text: on ? 'ON' : '' });
    if (on) await browser.browserAction.setBadgeBackgroundColor({ tabId, color: '#16a34a' });
  } catch { /* closed */ }
}

browser.proxy.onRequest.addListener(
  details => {
    if (!Number.isInteger(details.tabId) || details.tabId < 0) return { type: 'direct' };
    if (!engine.isProxied(details.tabId)) return { type: 'direct' };
    const host = extractHost(details.url);
    if (!host || isLocalOrPrivateHost(host)) return { type: 'direct' };
    return { type: 'http', host: engine.proxyHost, port: engine.proxyPort };
  },
  { urls: ['<all_urls>'] }
);

browser.webNavigation.onCreatedNavigationTarget.addListener(async details => {
  if (engine.inheritChildTab(details.sourceTabId, details.tabId, details.url || '')) {
    await updateTabBadge(details.tabId);
    await applyWebRtcProtection();
  }
});

browser.tabs.onCreated.addListener(async tab => {
  if (Number.isInteger(tab.openerTabId) && Number.isInteger(tab.id)) {
    if (engine.inheritChildTab(tab.openerTabId, tab.id, tab.url || '')) {
      await updateTabBadge(tab.id);
      await applyWebRtcProtection();
    }
  }
});

browser.tabs.onRemoved.addListener(async tabId => {
  if (engine.removeTab(tabId)) await applyWebRtcProtection();
});

browser.commands.onCommand.addListener(async command => {
  if (command !== 'toggle-current-tab') return;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab && Number.isInteger(tab.id)) {
    engine.toggleTab(tab.id, tab.url || '');
    await updateTabBadge(tab.id);
    await applyWebRtcProtection();
    if (engine.reloadOnToggle && tab.url && /^https?:/i.test(tab.url)) {
      browser.tabs.reload(tab.id).catch(() => {});
    }
  }
});

browser.runtime.onMessage.addListener(async msg => {
  if (!msg || !msg.type) return { ok: false };
  if (msg.type === 'get-state') {
    const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
    const allTabs = await browser.tabs.query({});
    const tabMap = new Map(allTabs.map(t => [t.id, t]));
    return {
      ok: true,
      engineMode: 'firefox-tabid',
      activeTab: activeTab ? { id: activeTab.id, url: activeTab.url || '', title: activeTab.title || '' } : null,
      isCurrentProxied: activeTab ? engine.isProxied(activeTab.id) : false,
      proxiedTabs: engine.getProxiedTabs().map(p => {
        const info = tabMap.get(p.tabId);
        return { ...p, title: info ? info.title : 'Tab #' + p.tabId, url: info ? info.url : p.rootUrl };
      }),
      activeHosts: engine.getActiveHosts(),
      settings: {
        proxyHost: engine.proxyHost,
        proxyPort: engine.proxyPort,
        blockWebRTC: engine.blockWebRTC,
        inheritChildren: engine.inheritChildren,
        captureSubresources: engine.captureSubresources,
        reloadOnToggle: engine.reloadOnToggle,
      },
    };
  }
  if (msg.type === 'toggle-tab') {
    const res = engine.toggleTab(msg.tabId, msg.url || '');
    await updateTabBadge(msg.tabId);
    await applyWebRtcProtection();
    if (engine.reloadOnToggle && msg.url && /^https?:/i.test(msg.url)) {
      browser.tabs.reload(msg.tabId).catch(() => {});
    }
    return { ok: true, ...res };
  }
  if (msg.type === 'disable-tab') {
    const changed = engine.disableTab(msg.tabId);
    await updateTabBadge(msg.tabId);
    await applyWebRtcProtection();
    return { ok: true, changed };
  }
  if (msg.type === 'clear-all') {
    engine.clearAll();
    const all = await browser.tabs.query({});
    await Promise.all(all.map(t => updateTabBadge(t.id)));
    await applyWebRtcProtection();
    return { ok: true };
  }
  if (msg.type === 'update-settings') {
    engine.updateSettings(msg.patch || {});
    await browser.storage.local.set({ [SETTINGS_KEY]: msg.patch || {} });
    await applyWebRtcProtection();
    return { ok: true };
  }
  return { ok: false };
});

init();
