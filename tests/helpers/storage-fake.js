'use strict';
/**
 * In-memory stand-in for chrome.storage, with the callback signatures Chrome
 * uses, optional per-area write failures and a working chrome.runtime.lastError
 * (the only way a callback-style chrome.storage write reports a quota error).
 */

/**
 * @param {object} [options]
 * @param {{sync?: object, local?: object}} [options.initial] pre-filled areas
 * @param {{sync?: boolean, local?: boolean}} [options.failing] areas whose
 *        set/remove fails and sets chrome.runtime.lastError
 * @param {{sync?: string, local?: string}} [options.lastErrors] error messages
 */
function createStorageFake(options = {}) {
  const areas = {
    sync: { ...((options.initial && options.initial.sync) || {}) },
    local: { ...((options.initial && options.initial.local) || {}) },
  };
  const failing = options.failing || {};
  const lastErrors = options.lastErrors || {};
  const listeners = [];
  let lastError = null;
  let onWrite = null;

  const runtime = { getURL: (path) => `chrome-extension://abc/${path}` };
  Object.defineProperty(runtime, 'lastError', {
    configurable: true,
    get: () => lastError,
  });

  function area(name) {
    return {
      get(keys, cb) {
        const out = {};
        (keys || []).forEach((key) => {
          if (Object.prototype.hasOwnProperty.call(areas[name], key)) out[key] = areas[name][key];
        });
        cb(out);
      },
      set(items, cb) {
        if (failing[name]) {
          lastError = { message: lastErrors[name] || 'quota exceeded' };
          if (onWrite) onWrite(name, items);
          cb();
          lastError = null;
          return;
        }
        Object.assign(areas[name], items);
        if (onWrite) onWrite(name, items);
        cb();
      },
      remove(key, cb) {
        if (failing[name]) {
          lastError = { message: lastErrors[name] || 'quota exceeded' };
          if (onWrite) onWrite(name, key);
          cb();
          lastError = null;
          return;
        }
        delete areas[name][key];
        if (onWrite) onWrite(name, key);
        cb();
      },
    };
  }

  const api = {
    sync: area('sync'),
    local: area('local'),
    onChanged: { addListener: (fn) => listeners.push(fn) },
  };

  return {
    areas,
    listeners,
    chrome: { runtime, storage: api },
    /** Called after each set/remove attempt with the area name and payload. */
    set onWrite(fn) {
      onWrite = fn;
    },
  };
}

/** Installs the fake on a page created by helpers/dom.createPage(). */
function installChromeStorage(page, options) {
  const fake = createStorageFake(options);
  page.window.chrome = fake.chrome;
  return fake;
}

module.exports = { createStorageFake, installChromeStorage };
