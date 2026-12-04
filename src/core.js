// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 PhyJason (https://github.com/PhyJason/TabProxy)

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TabProxyCore = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const AUTHOR_META = Object.freeze({
    author: 'PhyJason',
    repo: 'https://github.com/PhyJason/TabProxy',
    license: 'GPL-3.0-only',
    signature: 'tabproxy-phyjason-v2',
  });

  const DNS_PRESETS = {
    'remote-socks5': {
      id: 'remote-socks5',
      label: 'SOCKS5 远程解析 DNS (防泄漏推荐)',
      dohUrl: 'https://cloudflare-dns.com/dns-query',
      dohTemplate: 'https://cloudflare-dns.com/dns-query',
      clashDns: ['https://1.1.1.1/dns-query', 'https://8.8.8.8/dns-query'],
    },
    cloudflare: {
      id: 'cloudflare',
      label: 'Cloudflare DoH (1.1.1.1)',
      dohUrl: 'https://cloudflare-dns.com/dns-query',
      dohTemplate: 'https://cloudflare-dns.com/dns-query',
      clashDns: ['https://1.1.1.1/dns-query', 'https://1.0.0.1/dns-query'],
    },
    google: {
      id: 'google',
      label: 'Google DoH (8.8.8.8)',
      dohUrl: 'https://dns.google/resolve',
      dohTemplate: 'https://dns.google/dns-query',
      clashDns: ['https://8.8.8.8/dns-query', 'https://8.8.4.4/dns-query'],
    },
    quad9: {
      id: 'quad9',
      label: 'Quad9 DoH (9.9.9.9)',
      dohUrl: 'https://dns.quad9.net:5053/dns-query',
      dohTemplate: 'https://dns.quad9.net/dns-query',
      clashDns: ['https://9.9.9.9/dns-query'],
    },
    alidns: {
      id: 'alidns',
      label: '阿里 DoH (223.5.5.5)',
      dohUrl: 'https://dns.alidns.com/resolve',
      dohTemplate: 'https://dns.alidns.com/dns-query',
      clashDns: ['https://223.5.5.5/dns-query', 'https://dns.alidns.com/dns-query'],
    },
    dnspod: {
      id: 'dnspod',
      label: '腾讯 DoH (119.29.29.29)',
      dohUrl: 'https://doh.pub/dns-query',
      dohTemplate: 'https://doh.pub/dns-query',
      clashDns: ['https://doh.pub/dns-query', 'https://1.12.12.12/dns-query'],
    },
  };

  const DEFAULT_CUSTOM_PROFILE = {
    proxyScheme: 'socks5',
    dnsPreset: '',
    customDoh: '',
    tzPreset: '',
    blockWebRTC: false,
    spoofTimezone: false,
    spoofLocale: false,
    spoofFonts: false,
  };

  const MODE_PRESETS = {
    claude: {
      id: 'claude',
      label: 'Claude Mode',
      sub: 'Private Max',
      proxyScheme: 'socks5',
      dnsPreset: 'remote-socks5',
      tzPreset: 'auto',
      blockWebRTC: true,
      spoofTimezone: true,
      spoofLocale: true,
      spoofFonts: true,
    },
    'proxy-only': {
      id: 'proxy-only',
      label: '仅代理',
      sub: '纯转发',
      proxyScheme: 'socks5',
      dnsPreset: 'remote-socks5',
      tzPreset: 'auto',
      blockWebRTC: false,
      spoofTimezone: false,
      spoofLocale: false,
      spoofFonts: false,
    },
    standard: {
      id: 'standard',
      label: '普通模式',
      sub: 'DNS + WebRTC',
      proxyScheme: 'socks5',
      dnsPreset: 'remote-socks5',
      tzPreset: 'auto',
      blockWebRTC: true,
      spoofTimezone: false,
      spoofLocale: false,
      spoofFonts: false,
    },
  };

  const COUNTRY_TO_TZ = {
    JP: 'Asia/Tokyo',
    US: 'America/Los_Angeles',
    SG: 'Asia/Singapore',
    GB: 'Europe/London',
    UK: 'Europe/London',
    DE: 'Europe/Berlin',
    FR: 'Europe/Paris',
    NL: 'Europe/Amsterdam',
    CA: 'America/Toronto',
    AU: 'Australia/Sydney',
    KR: 'Asia/Seoul',
    HK: 'Asia/Hong_Kong',
    TW: 'Asia/Taipei',
    IN: 'Asia/Kolkata',
  };

  const TZ_PRESETS = {
    auto: '自动匹配代理节点时区 (推荐)',
    'Asia/Tokyo': '日本 · Asia/Tokyo (UTC+9)',
    'America/Los_Angeles': '美西 · America/Los_Angeles (UTC-8)',
    'America/New_York': '美东 · America/New_York (UTC-5)',
    'Europe/London': '英国 · Europe/London (UTC+0)',
    'Asia/Singapore': '新加坡 · Asia/Singapore (UTC+8)',
  };

  function resolveTimezoneForCountry(countryCode, fallback = 'Asia/Tokyo') {
    if (!countryCode || typeof countryCode !== 'string') return fallback;
    const cc = countryCode.trim().toUpperCase();
    return COUNTRY_TO_TZ[cc] || fallback;
  }

  // Executed in the page MAIN world via chrome.scripting.executeScript({ func })
  // and mirrored in src/spoof-main.js for zero-race document_start injection.
  // Must stay completely self-contained with zero outer closure references.
  function applyPageSpoof(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    const g = typeof globalThis !== 'undefined' ? globalThis : window;
    g.__tabProxySpoofCfg = cfg;
    try {
      if (typeof g.sessionStorage !== 'undefined' && g.sessionStorage) {
        g.sessionStorage.setItem('__tp_spoof_v2', JSON.stringify(cfg));
      }
    } catch { /* ignore opaque origins */ }

    if (g.__tabProxySpoofInstalled) return;
    g.__tabProxySpoofInstalled = true;

    const nativeNames = new WeakMap();
    const OrigFnToString = Function.prototype.toString;
    const patchedToString = function toString() {
      if (nativeNames.has(this)) {
        return 'function ' + nativeNames.get(this) + '() { [native code] }';
      }
      return OrigFnToString.call(this);
    };
    nativeNames.set(patchedToString, 'toString');
    try {
      Object.defineProperty(Function.prototype, 'toString', {
        value: patchedToString,
        writable: true,
        configurable: true,
      });
    } catch { /* ignore */ }

    function markNative(fn, name) {
      nativeNames.set(fn, name);
      return fn;
    }

    const OrigDTF = Intl.DateTimeFormat;
    const OrigGetOffset = Date.prototype.getTimezoneOffset;
    const OrigDateToString = Date.prototype.toString;
    const OrigDateToTimeString = Date.prototype.toTimeString;

    function getOffsetMinutes(date, tz) {
      try {
        const parts = new OrigDTF('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(date);
        for (let i = 0; i < parts.length; i++) {
          if (parts[i].type !== 'timeZoneName') continue;
          const v = parts[i].value || '';
          if (v === 'GMT' || v === 'UTC') return 0;
          const m = v.match(/^GMT([+-])(\d{1,2})(?::?(\d{2}))?$/);
          if (m) {
            const mins = Number(m[2]) * 60 + (m[3] ? Number(m[3]) : 0);
            return m[1] === '+' ? -mins : mins;
          }
        }
      } catch { /* fallback */ }
      return OrigGetOffset.call(date);
    }

    Date.prototype.getTimezoneOffset = markNative(function getTimezoneOffset() {
      const c = g.__tabProxySpoofCfg;
      if (c && c.spoofTimezone && c.timeZone && !isNaN(this.getTime())) {
        return getOffsetMinutes(this, c.timeZone);
      }
      return OrigGetOffset.call(this);
    }, 'getTimezoneOffset');

    Date.prototype.toString = markNative(function toString() {
      const c = g.__tabProxySpoofCfg;
      if (c && c.spoofTimezone && c.timeZone && !isNaN(this.getTime())) {
        try {
          const off = getOffsetMinutes(this, c.timeZone);
          const sign = off <= 0 ? '+' : '-';
          const abs = Math.abs(off);
          const hh = String(Math.floor(abs / 60)).padStart(2, '0');
          const mm = String(abs % 60).padStart(2, '0');
          const parts = new OrigDTF('en-US', {
            timeZone: c.timeZone,
            weekday: 'short', month: 'short', day: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
          }).formatToParts(this);
          const map = {};
          for (let i = 0; i < parts.length; i++) map[parts[i].type] = parts[i].value;
          const hr = map.hour === '24' ? '00' : map.hour;
          return `${map.weekday} ${map.month} ${map.day} ${map.year} ${hr}:${map.minute}:${map.second} GMT${sign}${hh}${mm} (${c.timeZone})`;
        } catch { /* fallback */ }
      }
      return OrigDateToString.call(this);
    }, 'toString');

    Date.prototype.toTimeString = markNative(function toTimeString() {
      const c = g.__tabProxySpoofCfg;
      if (c && c.spoofTimezone && c.timeZone && !isNaN(this.getTime())) {
        const s = Date.prototype.toString.call(this);
        const idx = s.search(/\d{2}:\d{2}:\d{2}/);
        if (idx >= 0) return s.slice(idx);
      }
      return OrigDateToTimeString.call(this);
    }, 'toTimeString');

    const OrigToLocaleString = Date.prototype.toLocaleString;
    const OrigToLocaleDateString = Date.prototype.toLocaleDateString;
    const OrigToLocaleTimeString = Date.prototype.toLocaleTimeString;
    const OrigNumToLocaleString = Number.prototype.toLocaleString;

    function patchDateLocale(origFn, name) {
      return markNative(function (locales, options) {
        const c = g.__tabProxySpoofCfg;
        let nextLoc = locales;
        let nextOpts = options;
        if (c && c.spoofLocale && c.locale && nextLoc === undefined) {
          nextLoc = c.locale;
        }
        if (c && c.spoofTimezone && c.timeZone && (!nextOpts || nextOpts.timeZone === undefined)) {
          nextOpts = Object.assign({}, nextOpts || {}, { timeZone: c.timeZone });
        }
        return origFn.call(this, nextLoc, nextOpts);
      }, name);
    }
    Date.prototype.toLocaleString = patchDateLocale(OrigToLocaleString, 'toLocaleString');
    Date.prototype.toLocaleDateString = patchDateLocale(OrigToLocaleDateString, 'toLocaleDateString');
    Date.prototype.toLocaleTimeString = patchDateLocale(OrigToLocaleTimeString, 'toLocaleTimeString');
    Number.prototype.toLocaleString = markNative(function toLocaleString(locales, options) {
      const c = g.__tabProxySpoofCfg;
      const nextLoc = (c && c.spoofLocale && c.locale && locales === undefined) ? c.locale : locales;
      return OrigNumToLocaleString.call(this, nextLoc, options);
    }, 'toLocaleString');

    function patchIntlCtor(name, withTimeZone) {
      const OrigCtor = Intl[name];
      if (typeof OrigCtor !== 'function') return;
      const OrigResolved = OrigCtor.prototype && OrigCtor.prototype.resolvedOptions;
      const metaMap = new WeakMap();

      function WrappedIntl(locales, options) {
        const c = g.__tabProxySpoofCfg;
        const explicitLocale = locales !== undefined;
        const explicitTimeZone = !!(options && options.timeZone !== undefined);
        let nextLocales = locales;
        let nextOpts = options;
        if (c && c.spoofLocale && c.locale && !explicitLocale) {
          nextLocales = c.locale;
        }
        if (withTimeZone && c && c.spoofTimezone && c.timeZone && !explicitTimeZone) {
          nextOpts = Object.assign({}, options || {}, { timeZone: c.timeZone });
        }
        const inst = new.target ? new OrigCtor(nextLocales, nextOpts) : OrigCtor(nextLocales, nextOpts);
        if (inst && typeof inst === 'object') {
          metaMap.set(inst, { explicitLocale, explicitTimeZone });
        }
        return inst;
      }

      WrappedIntl.prototype = OrigCtor.prototype;
      if (typeof OrigCtor.supportedLocalesOf === 'function') {
        WrappedIntl.supportedLocalesOf = markNative(function supportedLocalesOf(locales, options) {
          return OrigCtor.supportedLocalesOf(locales, options);
        }, 'supportedLocalesOf');
      }
      markNative(WrappedIntl, name);

      if (typeof OrigResolved === 'function') {
        OrigCtor.prototype.resolvedOptions = markNative(function resolvedOptions() {
          const out = OrigResolved.call(this);
          const c = g.__tabProxySpoofCfg;
          const meta = metaMap.get(this) || { explicitLocale: false, explicitTimeZone: false };
          if (withTimeZone && c && c.spoofTimezone && c.timeZone && !meta.explicitTimeZone) {
            out.timeZone = c.timeZone;
          }
          if (c && c.spoofLocale && c.locale && !meta.explicitLocale) {
            out.locale = c.locale;
          }
          return out;
        }, 'resolvedOptions');
      }

      try {
        Object.defineProperty(Intl, name, {
          value: WrappedIntl,
          writable: true,
          configurable: true,
        });
      } catch { /* ignore */ }
    }

    patchIntlCtor('DateTimeFormat', true);
    patchIntlCtor('NumberFormat', false);
    patchIntlCtor('Collator', false);
    patchIntlCtor('RelativeTimeFormat', false);
    patchIntlCtor('PluralRules', false);

    if (typeof g.navigator === 'object' && g.navigator) {
      const navProto = typeof g.Navigator === 'function' ? g.Navigator.prototype : g.navigator;
      const langDesc = Object.getOwnPropertyDescriptor(navProto, 'language');
      const langsDesc = Object.getOwnPropertyDescriptor(navProto, 'languages');
      const origLangGetter = langDesc && langDesc.get;
      const origLangsGetter = langsDesc && langsDesc.get;
      const origLangVal = g.navigator.language;
      const origLangsVal = g.navigator.languages;

      try {
        Object.defineProperty(navProto, 'language', {
          get: markNative(function language() {
            const c = g.__tabProxySpoofCfg;
            if (c && c.spoofLocale && c.locale) return c.locale;
            return origLangGetter ? origLangGetter.call(this) : origLangVal;
          }, 'get language'),
          configurable: true,
        });
        Object.defineProperty(navProto, 'languages', {
          get: markNative(function languages() {
            const c = g.__tabProxySpoofCfg;
            if (c && c.spoofLocale && c.locale) {
              const base = c.locale.split('-')[0];
              return Object.freeze(base !== c.locale ? [c.locale, base] : [c.locale]);
            }
            return origLangsGetter ? origLangsGetter.call(this) : origLangsVal;
          }, 'get languages'),
          configurable: true,
        });
      } catch { /* ignore */ }
    }

    // Canvas / FontFaceSet CJK font probing defense (leaves DOM CSS untouched)
    const CJK_FONT_RE = /(?:microsoft\s*yahei(?:\s*ui)?|microsoft\s*jhenghei|nsimsun|simsun(?:-extb)?|simhei|fangsong|kaiti|pingfang(?:\s*(?:sc|tc|hk))?|hiragino\s*(?:sans\s*gb|kaku\s*gothic|mincho)|stheiti|stsong|stfangsong|stkaiti|stxihei|stzhongsong|stcaiyun|sthupo|stliti|stxinwei|songti\s*(?:sc|tc)|heiti\s*(?:sc|tc)|noto\s*(?:sans|serif)\s*cjk(?:\s*(?:sc|tc|jp|kr))?|source\s*han\s*(?:sans|serif)(?:\s*(?:cn|tw|hk|jp|kr))?|wenquanyi(?:\s*(?:micro\s*hei|zen\s*hei))?|dengxian|youyuan|lisu|pmingliu|mingliu|dfkai-sb|meiryo|yu\s*gothic|ms\s*(?:pgothic|gothic|pmincho|mincho)|malgun\s*gothic|微软雅黑|宋体|新宋体|黑体|楷体|仿宋|苹方|思源黑体|思源宋体|等线|华文细黑|华文黑体|华文宋体)/i;

    function stripCjkFonts(fontSpec) {
      if (typeof fontSpec !== 'string' || !CJK_FONT_RE.test(fontSpec)) return fontSpec;
      const sizeMatch = fontSpec.match(/^(.*?\b\d+(?:\.\d+)?(?:px|pt|em|rem|ex|ch|vw|vh|cm|mm|in|%)(?:\s*\/\s*(?:normal|\d+(?:\.\d+)?(?:px|pt|em|rem|%)?))?\s+)(.+)$/i);
      if (!sizeMatch) return fontSpec;
      const prefix = sizeMatch[1];
      const families = sizeMatch[2].split(',').map(s => s.trim()).filter(Boolean);
      const kept = families.filter(f => !CJK_FONT_RE.test(f.replace(/^['"]|['"]$/g, '')));
      return prefix + (kept.length ? kept.join(', ') : 'sans-serif');
    }

    for (const ctorName of ['CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D']) {
      const Ctor = g[ctorName];
      if (!Ctor || !Ctor.prototype) continue;
      const desc = Object.getOwnPropertyDescriptor(Ctor.prototype, 'font');
      if (!desc || typeof desc.set !== 'function' || typeof desc.get !== 'function') continue;
      try {
        Object.defineProperty(Ctor.prototype, 'font', {
          get: markNative(function font() {
            return desc.get.call(this);
          }, 'get font'),
          set: markNative(function font(val) {
            const c = g.__tabProxySpoofCfg;
            const nextVal = (c && c.spoofFonts) ? stripCjkFonts(val) : val;
            return desc.set.call(this, nextVal);
          }, 'set font'),
          configurable: true,
        });
      } catch { /* ignore */ }
    }

    if (g.FontFaceSet && g.FontFaceSet.prototype && typeof g.FontFaceSet.prototype.check === 'function') {
      const origCheck = g.FontFaceSet.prototype.check;
      g.FontFaceSet.prototype.check = markNative(function check(font, text) {
        const c = g.__tabProxySpoofCfg;
        if (c && c.spoofFonts && typeof font === 'string' && CJK_FONT_RE.test(font)) {
          return false;
        }
        return origCheck.call(this, font, text);
      }, 'check');
    }
  }

  const TWO_PART_TLDS = new Set([
    'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'edu.cn',
    'co.uk', 'org.uk', 'co.jp', 'ne.jp', 'or.jp',
    'com.hk', 'com.tw', 'com.sg', 'com.au', 'co.kr',
  ]);

  function extractHost(url) {
    if (!url || typeof url !== 'string') return null;
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      return u.hostname ? u.hostname.toLowerCase() : null;
    } catch {
      return null;
    }
  }

  function isLocalOrPrivateHost(host) {
    if (!host) return true;
    const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
    if (h === 'localhost' || h.endsWith('.local') || h === '::1') return true;
    const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (!m) return false;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    return false;
  }

  function getBaseDomain(host) {
    if (!host) return null;
    const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':')) return h;
    const parts = h.split('.').filter(Boolean);
    if (parts.length <= 2) return h;
    const lastTwo = parts.slice(-2).join('.');
    if (TWO_PART_TLDS.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  }

  function getDnsPresetInfo(dnsPreset, customDoh = '') {
    if (dnsPreset === 'custom' && customDoh && /^https:\/\//i.test(customDoh.trim())) {
      const clean = customDoh.trim();
      return {
        id: 'custom',
        label: '自定义 DoH',
        dohUrl: clean,
        dohTemplate: clean,
        clashDns: [clean],
      };
    }
    return DNS_PRESETS[dnsPreset] || DNS_PRESETS['remote-socks5'];
  }

  function buildFlClashDnsYaml(dnsPreset, customDoh = '') {
    const info = getDnsPresetInfo(dnsPreset, customDoh);
    const nsLines = info.clashDns.map(u => `    - "${u}"`).join('\n');
    return [
      'dns:',
      '  enable: true',
      '  ipv6: false',
      '  enhanced-mode: "fake-ip"',
      '  respect-rules: true',
      '  default-nameserver:',
      '    - "223.5.5.5"',
      '    - "119.29.29.29"',
      '  nameserver:',
      nsLines,
    ].join('\n');
  }

  class TabProxyEngine {
    constructor(opts = {}) {
      this.proxyHost = opts.proxyHost || '127.0.0.1';
      this.proxyPort = Number(opts.proxyPort) || 7890;
      this.theme = opts.theme === 'light' ? 'light' : 'dark';
      this.activeMode = (opts.activeMode && (MODE_PRESETS[opts.activeMode] || opts.activeMode === 'custom'))
        ? opts.activeMode
        : 'claude';
      this.customProfile = {
        ...DEFAULT_CUSTOM_PROFILE,
        ...(opts.customProfile && typeof opts.customProfile === 'object' ? opts.customProfile : {}),
      };
      this.detectedTz = opts.detectedTz || '';
      this.spoofLocaleCode = opts.spoofLocaleCode || 'en-US';
      this.showFloatingWidget = opts.showFloatingWidget !== false;
      this.inheritChildren = opts.inheritChildren !== false;
      this.captureSubresources = opts.captureSubresources !== false;
      this.reloadOnToggle = opts.reloadOnToggle !== false;
      this.tabs = new Map();

      this.applyActiveMode();
      if (opts.proxyScheme === 'http' || opts.proxyScheme === 'socks5') this.proxyScheme = opts.proxyScheme;
      if (opts.dnsPreset !== undefined) this.dnsPreset = opts.dnsPreset || 'remote-socks5';
      if (opts.customDoh !== undefined) this.customDoh = opts.customDoh || '';
      if (opts.tzPreset !== undefined) this.tzPreset = opts.tzPreset || 'auto';
      if (opts.blockWebRTC !== undefined) this.blockWebRTC = !!opts.blockWebRTC;
      if (opts.spoofTimezone !== undefined) this.spoofTimezone = !!opts.spoofTimezone;
      if (opts.spoofLocale !== undefined) this.spoofLocale = !!opts.spoofLocale;
      if (opts.spoofFonts !== undefined) this.spoofFonts = !!opts.spoofFonts;
    }

    isProxied(tabId) {
      return Number.isInteger(tabId) && this.tabs.has(tabId);
    }

    proxiedCount() {
      return this.tabs.size;
    }

    applyActiveMode() {
      if (this.activeMode === 'custom') {
        const cp = this.customProfile || DEFAULT_CUSTOM_PROFILE;
        this.proxyScheme = cp.proxyScheme === 'http' ? 'http' : 'socks5';
        this.dnsPreset = cp.dnsPreset || 'remote-socks5';
        this.customDoh = cp.customDoh || '';
        this.tzPreset = cp.tzPreset || 'auto';
        this.blockWebRTC = !!cp.blockWebRTC;
        this.spoofTimezone = !!cp.spoofTimezone;
        this.spoofLocale = !!cp.spoofLocale;
        this.spoofFonts = !!cp.spoofFonts;
        return;
      }
      const preset = MODE_PRESETS[this.activeMode] || MODE_PRESETS.claude;
      this.proxyScheme = preset.proxyScheme;
      this.dnsPreset = preset.dnsPreset;
      this.customDoh = '';
      this.tzPreset = preset.tzPreset;
      this.blockWebRTC = preset.blockWebRTC;
      this.spoofTimezone = preset.spoofTimezone;
      this.spoofLocale = preset.spoofLocale;
      this.spoofFonts = preset.spoofFonts;
    }

    getCustomSummary() {
      const cp = this.customProfile || DEFAULT_CUSTOM_PROFILE;
      const tags = [];
      if (cp.blockWebRTC) tags.push('WebRTC');
      if (cp.spoofTimezone) tags.push('时区');
      if (cp.spoofLocale) tags.push('语言');
      if (cp.spoofFonts) tags.push('字体');
      if (!tags.length && !cp.dnsPreset && !cp.tzPreset && cp.proxyScheme === 'socks5') {
        return '未配置 · 点✎设';
      }
      if (tags.length) {
        return `已启 ${tags.length} 项 · ${tags.slice(0, 2).join('/')}`;
      }
      const extras = [];
      if (cp.proxyScheme === 'http') extras.push('HTTP');
      if (cp.dnsPreset) extras.push('DNS');
      if (cp.tzPreset) extras.push('时区');
      return `已配置 · ${extras.join('/')}`;
    }

    updateSettings(patch = {}) {
      if (patch.theme === 'light' || patch.theme === 'dark') {
        this.theme = patch.theme;
      }
      if (patch.resetCustomProfile) {
        this.customProfile = { ...DEFAULT_CUSTOM_PROFILE };
      }
      if (patch.customProfile && typeof patch.customProfile === 'object') {
        const cp = patch.customProfile;
        if (cp.proxyScheme === 'http' || cp.proxyScheme === 'socks5') {
          this.customProfile.proxyScheme = cp.proxyScheme;
        }
        if (cp.dnsPreset !== undefined) this.customProfile.dnsPreset = String(cp.dnsPreset || '').trim();
        if (cp.customDoh !== undefined) this.customProfile.customDoh = String(cp.customDoh || '').trim();
        if (cp.tzPreset !== undefined) this.customProfile.tzPreset = String(cp.tzPreset || '').trim();
        if (cp.blockWebRTC !== undefined) this.customProfile.blockWebRTC = !!cp.blockWebRTC;
        if (cp.spoofTimezone !== undefined) this.customProfile.spoofTimezone = !!cp.spoofTimezone;
        if (cp.spoofLocale !== undefined) this.customProfile.spoofLocale = !!cp.spoofLocale;
        if (cp.spoofFonts !== undefined) this.customProfile.spoofFonts = !!cp.spoofFonts;
      }

      let appliedMode = false;
      if (patch.activeMode && (MODE_PRESETS[patch.activeMode] || patch.activeMode === 'custom')) {
        this.activeMode = patch.activeMode;
        this.applyActiveMode();
        appliedMode = true;
      } else if ((patch.customProfile || patch.resetCustomProfile) && this.activeMode === 'custom') {
        this.applyActiveMode();
        appliedMode = true;
      }

      if (patch.proxyHost !== undefined && String(patch.proxyHost).trim()) {
        this.proxyHost = String(patch.proxyHost).trim();
      }
      if (patch.proxyPort !== undefined) {
        const port = Number(patch.proxyPort);
        if (Number.isInteger(port) && port > 0 && port <= 65535) {
          this.proxyPort = port;
        }
      }
      if (patch.proxyScheme === 'http' || patch.proxyScheme === 'socks5') {
        this.proxyScheme = patch.proxyScheme;
      }
      if (patch.dnsPreset !== undefined && String(patch.dnsPreset).trim()) {
        this.dnsPreset = String(patch.dnsPreset).trim();
      }
      if (patch.customDoh !== undefined) {
        this.customDoh = String(patch.customDoh || '').trim();
      }
      if (patch.blockWebRTC !== undefined) this.blockWebRTC = !!patch.blockWebRTC;
      if (patch.spoofTimezone !== undefined) this.spoofTimezone = !!patch.spoofTimezone;
      if (patch.tzPreset !== undefined && String(patch.tzPreset).trim()) {
        this.tzPreset = String(patch.tzPreset).trim();
      }
      if (patch.detectedTz !== undefined) {
        this.detectedTz = String(patch.detectedTz || '').trim();
      }
      if (patch.spoofLocale !== undefined) this.spoofLocale = !!patch.spoofLocale;
      if (patch.spoofLocaleCode !== undefined && String(patch.spoofLocaleCode).trim()) {
        this.spoofLocaleCode = String(patch.spoofLocaleCode).trim();
      }
      if (patch.spoofFonts !== undefined) this.spoofFonts = !!patch.spoofFonts;
      if (patch.showFloatingWidget !== undefined) this.showFloatingWidget = !!patch.showFloatingWidget;
      if (patch.inheritChildren !== undefined) this.inheritChildren = !!patch.inheritChildren;
      if (patch.captureSubresources !== undefined) this.captureSubresources = !!patch.captureSubresources;
      if (patch.reloadOnToggle !== undefined) this.reloadOnToggle = !!patch.reloadOnToggle;
      return appliedMode;
    }

    enableTab(tabId, url = '', parentTabId = null) {
      if (!Number.isInteger(tabId) || tabId < 0) return false;
      const existed = this.tabs.has(tabId);
      const entry = existed
        ? this.tabs.get(tabId)
        : { hosts: new Set(), rootUrl: url || '', parentTabId, createdAt: Date.now() };
      if (url && !entry.rootUrl) entry.rootUrl = url;
      const host = extractHost(url);
      let hostAdded = false;
      if (host && !isLocalOrPrivateHost(host) && !entry.hosts.has(host)) {
        entry.hosts.add(host);
        hostAdded = true;
      }
      this.tabs.set(tabId, entry);
      return !existed || hostAdded;
    }

    disableTab(tabId) {
      return this.tabs.delete(tabId);
    }

    toggleTab(tabId, url = '') {
      if (this.isProxied(tabId)) {
        const changed = this.disableTab(tabId);
        return { enabled: false, changed };
      }
      const changed = this.enableTab(tabId, url, null);
      return { enabled: true, changed };
    }

    inheritChildTab(parentTabId, childTabId, initialUrl = '') {
      if (!this.inheritChildren) return false;
      if (!this.isProxied(parentTabId)) return false;
      if (!Number.isInteger(childTabId) || childTabId < 0) return false;
      this.enableTab(childTabId, initialUrl, parentTabId);
      return true;
    }

    recordRequest(tabId, url, isMainFrame = false) {
      if (!this.isProxied(tabId)) return false;
      if (!isMainFrame && !this.captureSubresources) return false;
      const host = extractHost(url);
      if (!host || isLocalOrPrivateHost(host)) return false;
      const entry = this.tabs.get(tabId);
      if (isMainFrame && url) entry.rootUrl = url;
      if (entry.hosts.has(host)) return false;
      entry.hosts.add(host);
      return true;
    }

    removeTab(tabId) {
      return this.tabs.delete(tabId);
    }

    pruneTabs(validTabIds) {
      const valid = validTabIds instanceof Set ? validTabIds : new Set(validTabIds || []);
      let removed = false;
      for (const tabId of Array.from(this.tabs.keys())) {
        if (!valid.has(tabId)) {
          this.tabs.delete(tabId);
          removed = true;
        }
      }
      return removed;
    }

    clearAll() {
      const had = this.tabs.size > 0;
      this.tabs.clear();
      return had;
    }

    getActiveHosts() {
      const all = new Set();
      for (const entry of this.tabs.values()) {
        for (const h of entry.hosts) all.add(h);
      }
      return Array.from(all).sort();
    }

    getActiveBaseDomains() {
      const all = new Set();
      for (const h of this.getActiveHosts()) {
        const base = getBaseDomain(h);
        if (base) all.add(base);
      }
      return Array.from(all).sort();
    }

    getProxiedTabs() {
      const out = [];
      for (const [tabId, entry] of this.tabs.entries()) {
        out.push({
          tabId,
          rootUrl: entry.rootUrl,
          parentTabId: entry.parentTabId,
          hosts: Array.from(entry.hosts).sort(),
          createdAt: entry.createdAt,
        });
      }
      return out.sort((a, b) => a.createdAt - b.createdAt);
    }

    buildPacScript(excludeActiveUrl = '') {
      const excludeHost = extractHost(excludeActiveUrl);
      const excludeBase = excludeHost ? getBaseDomain(excludeHost) : null;
      const domains = this.getActiveBaseDomains().filter(d => d !== excludeBase);
      const proxyStr = this.proxyScheme === 'socks5'
        ? `SOCKS5 ${this.proxyHost}:${this.proxyPort}; PROXY ${this.proxyHost}:${this.proxyPort}; DIRECT`
        : `PROXY ${this.proxyHost}:${this.proxyPort}; SOCKS5 ${this.proxyHost}:${this.proxyPort}; DIRECT`;
      return [
        'function FindProxyForURL(url, host) {',
        '  var h = (host || "").toLowerCase();',
        '  if (!h || h === "localhost" || h === "127.0.0.1" || h === "::1" || h.slice(-6) === ".local") return "DIRECT";',
        `  var DOMAINS = ${JSON.stringify(domains)};`,
        '  for (var i = 0; i < DOMAINS.length; i++) {',
        '    var d = DOMAINS[i];',
        '    if (h === d || (h.length > d.length && h.slice(-(d.length + 1)) === "." + d)) {',
        `      return ${JSON.stringify(proxyStr)};`,
        '    }',
        '  }',
        '  return "DIRECT";',
        '}',
      ].join('\n');
    }

    buildProxyConfig(activeTabId = null, activeTabUrl = '') {
      if (this.isProxied(activeTabId)) {
        return {
          mode: 'fixed_servers',
          rules: {
            singleProxy: {
              scheme: this.proxyScheme,
              host: this.proxyHost,
              port: this.proxyPort,
            },
            bypassList: ['localhost', '127.0.0.1', '[::1]', '<local>'],
          },
        };
      }
      if (this.proxiedCount() > 0) {
        return {
          mode: 'pac_script',
          pacScript: { data: this.buildPacScript(activeTabUrl) },
        };
      }
      return null;
    }

    getWebRtcPolicy(activeTabId = null) {
      if (this.blockWebRTC && (this.isProxied(activeTabId) || this.proxiedCount() > 0)) {
        return 'disable_non_proxied_udp';
      }
      return null;
    }

    getEffectiveTimezone() {
      if (this.tzPreset && this.tzPreset !== 'auto') {
        return this.tzPreset;
      }
      return this.detectedTz || 'Asia/Tokyo';
    }

    getSpoofConfig(tabId = null) {
      if (!this.isProxied(tabId)) return null;
      if (!this.spoofTimezone && !this.spoofLocale && !this.spoofFonts) return null;
      return {
        spoofTimezone: this.spoofTimezone,
        timeZone: this.getEffectiveTimezone(),
        spoofLocale: this.spoofLocale,
        locale: this.spoofLocaleCode || 'en-US',
        spoofFonts: this.spoofFonts,
      };
    }

    serialize() {
      return {
        proxyHost: this.proxyHost,
        proxyPort: this.proxyPort,
        theme: this.theme,
        activeMode: this.activeMode,
        customProfile: { ...this.customProfile },
        proxyScheme: this.proxyScheme,
        dnsPreset: this.dnsPreset,
        customDoh: this.customDoh,
        blockWebRTC: this.blockWebRTC,
        spoofTimezone: this.spoofTimezone,
        tzPreset: this.tzPreset,
        detectedTz: this.detectedTz,
        spoofLocale: this.spoofLocale,
        spoofLocaleCode: this.spoofLocaleCode,
        spoofFonts: this.spoofFonts,
        showFloatingWidget: this.showFloatingWidget,
        inheritChildren: this.inheritChildren,
        captureSubresources: this.captureSubresources,
        reloadOnToggle: this.reloadOnToggle,
        tabs: this.getProxiedTabs(),
      };
    }

    restore(snapshot) {
      if (!snapshot || typeof snapshot !== 'object') return;
      this.updateSettings(snapshot);
      this.tabs.clear();
      if (Array.isArray(snapshot.tabs)) {
        for (const item of snapshot.tabs) {
          if (!item || !Number.isInteger(item.tabId)) continue;
          this.tabs.set(item.tabId, {
            hosts: new Set(Array.isArray(item.hosts) ? item.hosts : []),
            rootUrl: item.rootUrl || '',
            parentTabId: Number.isInteger(item.parentTabId) ? item.parentTabId : null,
            createdAt: Number(item.createdAt) || Date.now(),
          });
        }
      }
    }
  }

  return {
    AUTHOR_META,
    DNS_PRESETS,
    DEFAULT_CUSTOM_PROFILE,
    MODE_PRESETS,
    COUNTRY_TO_TZ,
    TZ_PRESETS,
    resolveTimezoneForCountry,
    applyPageSpoof,
    extractHost,
    isLocalOrPrivateHost,
    getBaseDomain,
    getDnsPresetInfo,
    buildFlClashDnsYaml,
    TabProxyEngine,
  };
}));
