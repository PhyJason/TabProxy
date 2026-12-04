// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 PhyJason (https://github.com/PhyJason/TabProxy)

(function () {
  'use strict';
  const g = typeof globalThis !== 'undefined' ? globalThis : window;
  let cfg = null;
  try {
    const raw = typeof g.sessionStorage !== 'undefined' && g.sessionStorage
      ? g.sessionStorage.getItem('__tp_spoof_v2')
      : null;
    if (raw) cfg = JSON.parse(raw);
  } catch { /* ignore opaque origins */ }

  if (!cfg || typeof cfg !== 'object') {
    cfg = {
      spoofTimezone: true,
      timeZone: 'Asia/Tokyo',
      spoofLocale: true,
      locale: 'en-US',
      spoofFonts: true,
    };
  }

  g.__tabProxySpoofCfg = cfg;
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
})();
