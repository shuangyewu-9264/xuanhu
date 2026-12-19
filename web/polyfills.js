/* ==========================================================================
 * 旧内核补丁（Chromium 85–107）
 *
 * 现实里还可能有 Android System WebView 停在 85 的设备（2020 年）。
 * 语法上（?. ?? ??=）它们能解析，但少下面这些 API 会直接抛错：
 *   Array.prototype.at / findLast     (92 / 97)
 *   Object.hasOwn                     (93)
 *   structuredClone                   (98)
 *   AbortSignal.timeout               (103)
 *
 * 这个文件只用 ES5 写法，必须在所有游戏脚本之前加载。
 * ========================================================================== */
(function (root) {
  'use strict';

  /* Array.prototype.at（Chrome 92） */
  if (!Array.prototype.at) {
    Object.defineProperty(Array.prototype, 'at', {
      value: function at(n) {
        var len = this.length >>> 0;
        var k = Number(n) || 0;
        if (k < 0) k = len + k;
        if (k < 0 || k >= len) return undefined;
        return this[k];
      },
      writable: true, configurable: true,
    });
  }

  /* String.prototype.at（Chrome 92） */
  if (!String.prototype.at) {
    Object.defineProperty(String.prototype, 'at', {
      value: function at(n) {
        var len = this.length >>> 0;
        var k = Number(n) || 0;
        if (k < 0) k = len + k;
        if (k < 0 || k >= len) return undefined;
        return this.charAt(k);
      },
      writable: true, configurable: true,
    });
  }

  /* Array.prototype.findLast（Chrome 97） */
  if (!Array.prototype.findLast) {
    Object.defineProperty(Array.prototype, 'findLast', {
      value: function findLast(predicate, thisArg) {
        if (this == null) throw new TypeError('Array.prototype.findLast called on null or undefined');
        if (typeof predicate !== 'function') throw new TypeError('predicate must be a function');
        for (var i = (this.length >>> 0) - 1; i >= 0; i--) {
          if (predicate.call(thisArg, this[i], i, this)) return this[i];
        }
        return undefined;
      },
      writable: true, configurable: true,
    });
  }

  /* Object.hasOwn（Chrome 93） */
  if (!Object.hasOwn) {
    Object.hasOwn = function hasOwn(object, key) {
      if (object == null) throw new TypeError('Cannot convert undefined or null to object');
      return Object.prototype.hasOwnProperty.call(Object(object), key);
    };
  }

  /* structuredClone（Chrome 98）：够用的深拷贝，保留对象/数组/日期/Map/Set */
  if (typeof root.structuredClone !== 'function') {
    var clone = function (value, seen) {
      if (value === null || typeof value !== 'object') return value;
      if (seen.has(value)) return seen.get(value);
      var out;
      if (Array.isArray(value)) {
        out = [];
        seen.set(value, out);
        for (var i = 0; i < value.length; i++) out[i] = clone(value[i], seen);
        return out;
      }
      if (value instanceof Date) return new Date(value.getTime());
      if (value instanceof RegExp) return new RegExp(value.source, value.flags || '');
      if (typeof Map !== 'undefined' && value instanceof Map) {
        out = new Map();
        seen.set(value, out);
        value.forEach(function (v, k) { out.set(clone(k, seen), clone(v, seen)); });
        return out;
      }
      if (typeof Set !== 'undefined' && value instanceof Set) {
        out = new Set();
        seen.set(value, out);
        value.forEach(function (v) { out.add(clone(v, seen)); });
        return out;
      }
      if (typeof ArrayBuffer !== 'undefined' && value instanceof ArrayBuffer) return value.slice(0);
      out = Object.create(Object.getPrototypeOf(value));
      seen.set(value, out);
      var keys = Object.keys(value);
      for (var j = 0; j < keys.length; j++) out[keys[j]] = clone(value[keys[j]], seen);
      return out;
    };
    root.structuredClone = function structuredClone(value) { return clone(value, new Map()); };
  }

  /* Element.replaceChildren（Chrome 86） */
  if (typeof Element !== 'undefined' && !('replaceChildren' in Element.prototype)) {
    var replaceChildren = function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      for (var i = 0; i < arguments.length; i++) {
        var node = arguments[i];
        this.appendChild(typeof node === 'string' ? document.createTextNode(node) : node);
      }
    };
    Element.prototype.replaceChildren = replaceChildren;
    if (typeof Document !== 'undefined' && !('replaceChildren' in Document.prototype)) Document.prototype.replaceChildren = replaceChildren;
    if (typeof DocumentFragment !== 'undefined' && !('replaceChildren' in DocumentFragment.prototype)) DocumentFragment.prototype.replaceChildren = replaceChildren;
  }

  /* AbortSignal.timeout（Chrome 103） */
  if (typeof root.AbortSignal !== 'undefined' && typeof root.AbortSignal.timeout !== 'function') {
    root.AbortSignal.timeout = function timeout(milliseconds) {
      var controller = new root.AbortController();
      var ms = Number(milliseconds);
      if (!(ms > 0)) ms = 0;
      setTimeout(function () {
        try {
          controller.abort(new Error('TimeoutError'));
        } catch (e) {
          controller.abort();
        }
      }, ms);
      return controller.signal;
    };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
