// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 PhyJason (https://github.com/PhyJason/TabProxy)

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.resolve(__dirname, '..');
const {
  AUTHOR_META,
  DNS_PRESETS,
  DEFAULT_CUSTOM_PROFILE,
  MODE_PRESETS,
  resolveTimezoneForCountry,
  applyPageSpoof,
  extractHost,
  isLocalOrPrivateHost,
  getBaseDomain,
  buildFlClashDnsYaml,
  TabProxyEngine,
} = require(path.join(root, 'src', 'core.js'));

function evalPac(pacScript, url, host) {
  const sandbox = {};
  vm.runInNewContext(pacScript, sandbox);
  return sandbox.FindProxyForURL(url, host);
}

function testHostAndDomainHelpers() {
  assert.strictEqual(extractHost('https://Gemini.Google.com/app?x=1'), 'gemini.google.com');
  assert.strictEqual(extractHost('chrome://extensions'), null);
  assert.strictEqual(extractHost('edge://settings'), null);
  assert.strictEqual(getBaseDomain('ippure.com'), 'ippure.com');
  assert.strictEqual(getBaseDomain('my.ippure.com'), 'ippure.com');
  assert.strictEqual(getBaseDomain('v6.api.ippure.com'), 'ippure.com');
  assert.strictEqual(getBaseDomain('sub.example.com.cn'), 'example.com.cn');
  assert.strictEqual(getBaseDomain('182.118.239.136'), '182.118.239.136');
  assert.strictEqual(isLocalOrPrivateHost('localhost'), true);
  assert.strictEqual(isLocalOrPrivateHost('127.0.0.1'), true);
  assert.strictEqual(isLocalOrPrivateHost('192.168.1.50'), true);
  assert.strictEqual(isLocalOrPrivateHost('10.0.0.1'), true);
  assert.strictEqual(isLocalOrPrivateHost('172.20.0.5'), true);
  assert.strictEqual(isLocalOrPrivateHost('ippure.com'), false);
}

function testActiveFixedServersAndWildcardPac() {
  const eng = new TabProxyEngine({ proxyHost: '127.0.0.1', proxyPort: 7890 });
  assert.strictEqual(eng.proxyScheme, 'socks5');

  // Toggle tab 10 ON on ippure.com
  const t1 = eng.toggleTab(10, 'https://ippure.com/');
  assert.strictEqual(t1.enabled, true);

  // Active tab 10 is proxied -> must return fixed_servers socks5 (fixes ippure.com subdomain leak!)
  const cfgActive = eng.buildProxyConfig(10, 'https://ippure.com/');
  assert.strictEqual(cfgActive.mode, 'fixed_servers');
  assert.strictEqual(cfgActive.rules.singleProxy.scheme, 'socks5');
  assert.strictEqual(cfgActive.rules.singleProxy.host, '127.0.0.1');
  assert.strictEqual(cfgActive.rules.singleProxy.port, 7890);

  // Child tab 11 inherits proxy
  assert.strictEqual(eng.inheritChildTab(10, 11, 'https://accounts.google.com/signin'), true);
  assert.strictEqual(eng.isProxied(11), true);

  // Switch focus to unproxied tab 99 visiting baidu.com -> returns wildcard PAC
  const cfgBg = eng.buildProxyConfig(99, 'https://www.baidu.com/');
  assert.strictEqual(cfgBg.mode, 'pac_script');
  const expectedSocksPac = 'SOCKS5 127.0.0.1:7890; PROXY 127.0.0.1:7890; DIRECT';
  assert.strictEqual(evalPac(cfgBg.pacScript.data, 'https://ippure.com/', 'ippure.com'), expectedSocksPac);
  assert.strictEqual(evalPac(cfgBg.pacScript.data, 'https://my.ippure.com/api', 'my.ippure.com'), expectedSocksPac);
  assert.strictEqual(evalPac(cfgBg.pacScript.data, 'https://accounts.google.com/', 'accounts.google.com'), expectedSocksPac);
  assert.strictEqual(evalPac(cfgBg.pacScript.data, 'https://www.baidu.com/', 'www.baidu.com'), 'DIRECT');
  assert.strictEqual(evalPac(cfgBg.pacScript.data, 'http://127.0.0.1:7890/', '127.0.0.1'), 'DIRECT');

  // Even if unproxied tab 99 visits ippure.com, excludeActiveUrl keeps active unproxied tab DIRECT!
  const cfgSameDomainUnproxied = eng.buildProxyConfig(99, 'https://ippure.com/');
  assert.strictEqual(evalPac(cfgSameDomainUnproxied.pacScript.data, 'https://ippure.com/', 'ippure.com'), 'DIRECT');

  // Serialize / restore
  eng.updateSettings({ proxyScheme: 'http', dnsPreset: 'cloudflare', showFloatingWidget: false, blockWebRTC: false });
  const snap = eng.serialize();
  const eng2 = new TabProxyEngine();
  eng2.restore(snap);
  assert.strictEqual(eng2.proxyScheme, 'http');
  assert.strictEqual(eng2.dnsPreset, 'cloudflare');
  assert.strictEqual(eng2.showFloatingWidget, false);
  assert.strictEqual(eng2.blockWebRTC, false);
  assert.strictEqual(eng2.getWebRtcPolicy(10), null);
  eng2.updateSettings({ blockWebRTC: true });
  assert.strictEqual(eng2.getWebRtcPolicy(10), 'disable_non_proxied_udp');
  assert.strictEqual(eng2.isProxied(10), true);
  assert.strictEqual(eng2.isProxied(11), true);

  // Close all proxied tabs -> null (chrome.proxy.settings.clear)
  eng2.removeTab(10);
  eng2.removeTab(11);
  assert.strictEqual(eng2.buildProxyConfig(99, 'https://www.baidu.com/'), null);
  assert.strictEqual(eng2.getWebRtcPolicy(99), null);
}

function testDnsPresetsAndYaml() {
  for (const id of Object.keys(DNS_PRESETS)) {
    const yaml = buildFlClashDnsYaml(id);
    assert.ok(yaml.includes('enable: true'));
    assert.ok(yaml.includes('nameserver:'));
    assert.ok(yaml.includes('https://'));
  }
  const custom = buildFlClashDnsYaml('custom', 'https://my.dns.example/dns-query');
  assert.ok(custom.includes('https://my.dns.example/dns-query'));
}

function makeSpoofSandbox(initialStorage = {}) {
  const store = { ...initialStorage };
  const navigatorObj = {};
  Object.defineProperty(navigatorObj, 'language', { get: () => 'zh-CN', configurable: true });
  Object.defineProperty(navigatorObj, 'languages', { get: () => ['zh-CN', 'zh', 'en'], configurable: true });

  function CanvasRenderingContext2D() { this._font = '10px sans-serif'; }
  Object.defineProperty(CanvasRenderingContext2D.prototype, 'font', {
    get() { return this._font; },
    set(v) { this._font = v; },
    configurable: true,
  });

  function FontFaceSet() {}
  FontFaceSet.prototype.check = function check() { return true; };

  const sandbox = {
    navigator: navigatorObj,
    CanvasRenderingContext2D,
    FontFaceSet,
    sessionStorage: {
      getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
    },
    applyPageSpoof,
    store,
  };
  sandbox.globalThis = sandbox;
  sandbox.window = sandbox;
  return sandbox;
}

function assertSpoofedBehavior(sandbox) {
  const res = vm.runInNewContext(`
    const dtf = new Intl.DateTimeFormat().resolvedOptions();
    const nf = new Intl.NumberFormat().resolvedOptions();
    const col = new Intl.Collator().resolvedOptions();
    const rtf = new Intl.RelativeTimeFormat().resolvedOptions();
    const pr = new Intl.PluralRules().resolvedOptions();
    const explicitDtf = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC' }).resolvedOptions();
    const d = new Date('2026-06-01T00:00:00Z');
    const ctx = new CanvasRenderingContext2D();
    ctx.font = '72px "Microsoft YaHei", monospace';
    const fontCjk = ctx.font;
    ctx.font = '16px Arial, sans-serif';
    const fontClean = ctx.font;
    const ffs = new FontFaceSet();
    ({
      tz: dtf.timeZone,
      dtfLocale: dtf.locale,
      nfLocale: nf.locale,
      colLocale: col.locale,
      rtfLocale: rtf.locale,
      prLocale: pr.locale,
      explicitTz: explicitDtf.timeZone,
      explicitLoc: explicitDtf.locale,
      offset: d.getTimezoneOffset(),
      dateStr: d.toString(),
      lang: navigator.language,
      langs: Array.from(navigator.languages),
      nativeStr: Function.prototype.toString.call(Date.prototype.getTimezoneOffset),
      fontCjk,
      fontClean,
      ffsCjk: ffs.check('12px "SimSun"'),
      ffsClean: ffs.check('12px Arial'),
    });
  `, sandbox);

  assert.strictEqual(res.tz, 'Asia/Tokyo');
  assert.strictEqual(res.dtfLocale, 'en-US');
  assert.strictEqual(res.nfLocale, 'en-US');
  assert.strictEqual(res.colLocale, 'en-US');
  assert.strictEqual(res.rtfLocale, 'en-US');
  assert.strictEqual(res.prLocale, 'en-US');
  assert.strictEqual(res.explicitTz, 'UTC');
  assert.strictEqual(res.explicitLoc, 'fr-FR');
  assert.strictEqual(res.offset, -540);
  assert.ok(res.dateStr.includes('GMT+0900'));
  assert.strictEqual(res.lang, 'en-US');
  assert.deepStrictEqual(Array.from(res.langs), ['en-US', 'en']);
  assert.ok(res.nativeStr.includes('[native code]'));
  assert.strictEqual(res.fontCjk, '72px monospace');
  assert.strictEqual(res.fontClean, '16px Arial, sans-serif');
  assert.strictEqual(res.ffsCjk, false);
  assert.strictEqual(res.ffsClean, true);
}

function testFingerprintSpoofing() {
  assert.strictEqual(resolveTimezoneForCountry('JP'), 'Asia/Tokyo');
  assert.strictEqual(resolveTimezoneForCountry('us'), 'America/Los_Angeles');
  assert.strictEqual(resolveTimezoneForCountry('ZZ'), 'Asia/Tokyo');

  const eng = new TabProxyEngine();
  assert.strictEqual(eng.getSpoofConfig(10), null);
  eng.toggleTab(10, 'https://ippure.com/');
  const cfg = eng.getSpoofConfig(10);
  assert.strictEqual(cfg.spoofTimezone, true);
  assert.strictEqual(cfg.timeZone, 'Asia/Tokyo');
  assert.strictEqual(cfg.spoofLocale, true);
  assert.strictEqual(cfg.locale, 'en-US');
  assert.strictEqual(cfg.spoofFonts, true);

  // Test applyPageSpoof serialized as MAIN-world function (mirrors chrome.scripting.executeScript)
  const sb1 = makeSpoofSandbox();
  vm.runInNewContext(`(${applyPageSpoof.toString()})(${JSON.stringify(cfg)})`, sb1);
  assertSpoofedBehavior(sb1);
  assert.ok(sb1.store['__tp_spoof_v2']);

  // Test src/spoof-main.js directly at document_start
  const spoofMainSrc = fs.readFileSync(path.join(root, 'src', 'spoof-main.js'), 'utf8');
  const sb2 = makeSpoofSandbox();
  vm.runInNewContext(spoofMainSrc, sb2);
  assertSpoofedBehavior(sb2);
}

function testModesThemeAndCustomProfile() {
  const eng = new TabProxyEngine();
  assert.strictEqual(eng.activeMode, 'claude');
  assert.strictEqual(eng.theme, 'dark');
  assert.deepStrictEqual(eng.customProfile, DEFAULT_CUSTOM_PROFILE);
  assert.strictEqual(eng.getCustomSummary(), '未配置 · 点✎设');

  // Edit custom profile while in Claude Mode -> must NOT mutate Claude Mode active settings
  eng.updateSettings({
    customProfile: { blockWebRTC: true, spoofTimezone: true, dnsPreset: 'cloudflare' },
  });
  assert.strictEqual(eng.activeMode, 'claude');
  assert.strictEqual(eng.dnsPreset, MODE_PRESETS.claude.dnsPreset);
  assert.strictEqual(eng.spoofFonts, true);
  assert.ok(eng.getCustomSummary().startsWith('已启 2 项'));

  // Switch through modes -> customProfile must stay intact
  eng.updateSettings({ activeMode: 'proxy-only' });
  assert.strictEqual(eng.blockWebRTC, false);
  assert.strictEqual(eng.spoofTimezone, false);

  eng.updateSettings({ activeMode: 'standard' });
  assert.strictEqual(eng.blockWebRTC, true);
  assert.strictEqual(eng.spoofTimezone, false);

  eng.updateSettings({ activeMode: 'custom' });
  assert.strictEqual(eng.blockWebRTC, true);
  assert.strictEqual(eng.spoofTimezone, true);
  assert.strictEqual(eng.spoofLocale, false);
  assert.strictEqual(eng.spoofFonts, false);
  assert.strictEqual(eng.dnsPreset, 'cloudflare');

  // Theme light/dark + resetCustomProfile + serialize/restore
  eng.updateSettings({ theme: 'light' });
  const snap = eng.serialize();
  const eng2 = new TabProxyEngine();
  eng2.restore(snap);
  assert.strictEqual(eng2.theme, 'light');
  assert.strictEqual(eng2.activeMode, 'custom');
  assert.strictEqual(eng2.customProfile.dnsPreset, 'cloudflare');

  eng2.updateSettings({ resetCustomProfile: true });
  assert.deepStrictEqual(eng2.customProfile, DEFAULT_CUSTOM_PROFILE);
  assert.strictEqual(eng2.getCustomSummary(), '未配置 · 点✎设');
  assert.strictEqual(eng2.blockWebRTC, false);
}

function testPopupDomIdsMatch() {
  const html = fs.readFileSync(path.join(root, 'src', 'popup.html'), 'utf8');
  const js = fs.readFileSync(path.join(root, 'src', 'popup.js'), 'utf8');
  const idRe = /document\.getElementById\('([^']+)'\)/g;
  const ids = [];
  let m;
  while ((m = idRe.exec(js)) !== null) ids.push(m[1]);
  assert.ok(ids.length > 10);
  for (const id of ids) {
    assert.ok(html.includes(`id="${id}"`), `Missing id="${id}" in src/popup.html`);
  }
}

function testFloatingWidgetReopenSafety() {
  const contentJs = fs.readFileSync(path.join(root, 'src', 'content.js'), 'utf8');
  const bgJs = fs.readFileSync(path.join(root, 'src', 'background.js'), 'utf8');
  assert.ok(contentJs.includes('__tabProxyWidgetCleanup'), 'content.js must clean up stale mounts');
  assert.ok(contentJs.includes('onStorageChanged'), 'content.js must listen to storage.onChanged');
  assert.ok(contentJs.includes("host.style.display = show ? '' : 'none'"), 'content.js must toggle host display');
  assert.ok(bgJs.includes("files: ['src/content.js']"), 'background.js must reinject content.js on unreachable tab');
}

async function testBackgroundServiceWorkerNoDeadlock() {
  const coreMod = require(path.join(root, 'src', 'core.js'));
  const bgSrc = fs.readFileSync(path.join(root, 'src', 'background.js'), 'utf8');

  let messageHandler = null;
  const injectedFiles = [];
  const storageData = {};
  const sessionData = {};

  const mockTabs = [
    { id: 1, active: true, discarded: false, status: 'complete', url: 'https://ippure.com/', title: 'IPPure' },
    { id: 2, active: false, discarded: true, status: 'unloaded', url: 'https://sleeping.example.com/', title: 'Sleeping' },
    { id: 3, active: false, discarded: false, status: 'loading', url: 'https://slow.example.com/', title: 'Slow' },
  ];

  const noopEvent = () => ({ addListener() {} });
  const mockChrome = {
    tabs: {
      query: async q => {
        if (q && q.active) return [mockTabs[0]];
        return mockTabs;
      },
      get: async id => mockTabs.find(t => t.id === id) || null,
      sendMessage: async () => { throw new Error('Receiving end does not exist'); },
      reload: async () => {},
      create: async () => {},
    },
    windows: { WINDOW_ID_NONE: -1, onFocusChanged: noopEvent() },
    storage: {
      local: {
        get: async k => (storageData[k] !== undefined ? { [k]: storageData[k] } : {}),
        set: async obj => Object.assign(storageData, obj),
      },
      session: {
        get: async k => (sessionData[k] !== undefined ? { [k]: sessionData[k] } : {}),
        set: async obj => Object.assign(sessionData, obj),
      },
    },
    proxy: { settings: { set: async () => {}, clear: async () => {} } },
    privacy: { network: { webRTCIPHandlingPolicy: { set: async () => {}, clear: async () => {} } } },
    action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
    scripting: {
      registerContentScripts: async () => {},
      unregisterContentScripts: async () => {},
      executeScript: async opts => {
        // Simulate a frozen tab 3 that never finishes if accidentally called
        if (opts && opts.target && opts.target.tabId === 3) {
          return new Promise(() => {});
        }
        if (opts && opts.files) {
          injectedFiles.push({ tabId: opts.target.tabId, files: opts.files });
        }
        return [];
      },
    },
    webNavigation: {
      onCreatedNavigationTarget: noopEvent(),
      onBeforeNavigate: noopEvent(),
      onCommitted: noopEvent(),
    },
    webRequest: { onBeforeRequest: noopEvent() },
    commands: { onCommand: noopEvent() },
    runtime: {
      onInstalled: noopEvent(),
      onStartup: noopEvent(),
      onMessage: { addListener: fn => { messageHandler = fn; } },
    },
  };
  mockChrome.tabs.onActivated = noopEvent();
  mockChrome.tabs.onCreated = noopEvent();
  mockChrome.tabs.onUpdated = noopEvent();
  mockChrome.tabs.onRemoved = noopEvent();

  const sandbox = {
    importScripts() {},
    chrome: mockChrome,
    console,
    setTimeout,
    clearTimeout,
    URL,
  };
  sandbox.self = { TabProxyCore: coreMod };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(bgSrc, sandbox);

  assert.strictEqual(typeof messageHandler, 'function');

  function callMsg(msg) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`Timeout waiting for ${msg.type}`)), 500);
      messageHandler(msg, {}, resp => {
        clearTimeout(t);
        resolve(resp);
      });
    });
  }

  const stateRes = await callMsg({ type: 'get-state' });
  assert.strictEqual(stateRes.ok, true);
  assert.strictEqual(stateRes.activeTab.id, 1);

  const toggleRes = await callMsg({ type: 'toggle-tab', tabId: 1, url: 'https://ippure.com/' });
  assert.strictEqual(toggleRes.ok, true);
  assert.strictEqual(toggleRes.enabled, true);

  injectedFiles.length = 0;
  const updRes = await callMsg({ type: 'update-settings', patch: { showFloatingWidget: true } });
  assert.strictEqual(updRes.ok, true);
  await new Promise(r => setTimeout(r, 20));
  assert.ok(injectedFiles.some(x => x.tabId === 1 && x.files.includes('src/content.js')), 'must reinject active tab 1');
  assert.ok(!injectedFiles.some(x => x.tabId === 2), 'must skip discarded sleeping tab 2');
}

function testManifestsAndAssets() {
  assert.strictEqual(AUTHOR_META.author, 'PhyJason');
  assert.strictEqual(AUTHOR_META.repo, 'https://github.com/PhyJason/TabProxy');
  assert.strictEqual(AUTHOR_META.license, 'GPL-3.0-only');
  assert.ok(fs.existsSync(path.join(root, 'LICENSE')), 'Missing LICENSE');
  assert.ok(fs.existsSync(path.join(root, 'NOTICE')), 'Missing NOTICE');

  const m3 = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
  assert.strictEqual(m3.version, '2.3.0');
  assert.strictEqual(m3.author, 'PhyJason');
  assert.strictEqual(m3.homepage_url, 'https://github.com/PhyJason/TabProxy');
  assert.ok(m3.permissions.includes('privacy'));
  assert.ok(m3.permissions.includes('scripting'));
  assert.ok(Array.isArray(m3.content_scripts) && m3.content_scripts[0].js.includes('src/content.js'));

  const m2 = JSON.parse(fs.readFileSync(path.join(root, 'manifest.firefox.json'), 'utf8'));
  assert.strictEqual(m2.version, '2.3.0');
  assert.strictEqual(m2.author, 'PhyJason');
  assert.strictEqual(m2.homepage_url, 'https://github.com/PhyJason/TabProxy');
  assert.ok(m2.permissions.includes('privacy'));

  for (const name of ['manifest.json', 'manifest.firefox.json']) {
    const data = JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
    assert.ok(data.name && data.version);
    for (const iconRel of Object.values(data.icons || {})) {
      assert.ok(fs.existsSync(path.join(root, iconRel)), `Missing icon: ${iconRel}`);
    }
  }
  const jsFiles = ['src/core.js', 'src/spoof-main.js', 'src/background.js', 'src/background.firefox.js', 'src/content.js', 'src/popup.js', 'test/tab-proxy.test.js'];
  for (const rel of jsFiles) {
    const abs = path.join(root, rel);
    assert.ok(fs.existsSync(abs), `Missing file: ${rel}`);
    const head = fs.readFileSync(abs, 'utf8').slice(0, 120);
    assert.ok(head.includes('SPDX-License-Identifier: GPL-3.0-only'), `Missing SPDX header in ${rel}`);
    assert.ok(head.includes('PhyJason'), `Missing author header in ${rel}`);
  }
  for (const rel of ['src/popup.html', 'src/popup.css']) {
    assert.ok(fs.existsSync(path.join(root, rel)), `Missing file: ${rel}`);
  }
}

testHostAndDomainHelpers();
testActiveFixedServersAndWildcardPac();
testDnsPresetsAndYaml();
testFingerprintSpoofing();
testModesThemeAndCustomProfile();
testPopupDomIdsMatch();
testFloatingWidgetReopenSafety();
testManifestsAndAssets();
Promise.resolve(testBackgroundServiceWorkerNoDeadlock()).then(() => {
  console.log('ALL TABPROXY TESTS PASSED');
}).catch(err => {
  console.error(err);
  process.exit(1);
});
