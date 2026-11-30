'use strict';
/**
 * In-memory stand-in for chrome.storage, with the callback signatures Chrome
 * uses, optional per-area write failures and a working chrome.runtime.lastError
 * (the only way a callback-style chrome.storage write reports a quota error).
 */

/**
 * @param {object} [options]
 * @param {{sync?: object, local?: object}} [options.initial] pre-filled areas
 * @param {{sync?: (boolean|{set?: boolean, remove?: boolean}),
 *          local?: (boolean|{set?: boolean, remove?: boolean})}} [options.failing]
 *        areas (or single operations) that fail and set chrome.runtime.lastError
 * @param {{sync?: string, local?: string}} [options.lastErrors] error messages
 */
function createStorageFake(options = {}) {
  const areas = {
    sync: { ...((options.initial && options.initial.sync) || {}) },
    local: { ...((options.initial && options.initial.local) || {}) },
  };
  const failing = options.failing || {};
  const lastErrors = options.lastErrors || {};

  /** true when the named area (or the named operation) is set to fail. */
  function fails(name, operation) {
    const flag = failing[name];
    if (flag === undefined || flag === null || flag === false) return false;
    if (flag === true) return true;
    return flag[operation] === true;
  }
  const listeners = [];
  let lastError = null;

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
        if (fails(name, 'set')) {
          lastError = { message: lastErrors[name] || 'quota exceeded' };
          cb();
          lastError = null;
          return;
        }
        Object.assign(areas[name], items);
        cb();
      },
      remove(key, cb) {
        if (fails(name, 'remove')) {
          lastError = { message: lastErrors[name] || 'quota exceeded' };
          cb();
          lastError = null;
          return;
        }
        delete areas[name][key];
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
  };
}

/** Installs the fake on a page created by helpers/dom.createPage(). */
function installChromeStorage(page, options) {
  const fake = createStorageFake(options);
  page.window.chrome = fake.chrome;
  return fake;
}

module.exports = { createStorageFake, installChromeStorage };
