/**
 * Prompt storage shared by the content script and the options page.
 *
 * Read path: chrome.storage.sync, then chrome.storage.local; when neither holds
 * a usable string the default baked into config.js is used. The content script
 * only reads, so a broken store can never break the button.
 *
 * Write path (used by src/options.js): savePrompt() writes sync, falls back to
 * local, and reports a reason when nothing could be stored.
 */
(function initStorage(global) {
  'use strict';

  /**
   * Picks the effective prompt out of raw storage values.
   * @param {*} stored raw value (may be undefined/null/non-string/blank)
   * @param {string} fallback
   * @returns {string}
   */
  function resolvePrompt(stored, fallback) {
    if (typeof stored === 'string' && stored.trim() !== '') return stored;
    return fallback;
  }

  function config() {
    return global.chatProvokerConfig || {};
  }

  function defaultPrompt() {
    return config().DEFAULT_PROMPT || '';
  }

  /** @returns {object|null} chrome.storage, or null outside an extension. */
  function storageApi() {
    var api = global.chrome;
    if (!api || !api.storage) return null;
    return api.storage;
  }

  function areaGet(area, key) {
    return new Promise(function (resolve) {
      if (!area || typeof area.get !== 'function') {
        resolve(undefined);
        return;
      }
      var settled = false;
      try {
        var maybePromise = area.get([key], function (items) {
          if (settled) return;
          settled = true;
          resolve(items ? items[key] : undefined);
        });
        // Firefox / newer Chrome return a promise as well.
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(
            function (items) {
              if (settled) return;
              settled = true;
              resolve(items ? items[key] : undefined);
            },
            function () {
              if (settled) return;
              settled = true;
              resolve(undefined);
            }
          );
        }
      } catch (err) {
        if (!settled) {
          settled = true;
          resolve(undefined);
        }
      }
    });
  }

  /**
   * Writes one key into one storage area.
   * @returns {Promise<{ok: boolean, reason?: string}>} never rejects
   */
  function areaSet(area, key, value) {
    return new Promise(function (resolve) {
      var settled = false;
      function done(ok, reason) {
        if (settled) return;
        settled = true;
        resolve({ ok: ok, reason: reason });
      }
      // chrome.runtime.lastError is the only way a callback-style write reports
      // a failure (quota, sync disabled); without checking it the write looks fine.
      function report() {
        var lastError = global.chrome && global.chrome.runtime && global.chrome.runtime.lastError;
        if (lastError && lastError.message) done(false, lastError.message);
        else done(true);
      }
      var payload = {};
      payload[key] = value;
      try {
        var maybePromise = area.set(payload, report);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(
            function () { done(true); },
            function (err) { done(false, (err && err.message) || 'set-failed'); }
          );
        }
      } catch (err) {
        done(false, (err && err.message) || 'set-threw');
      }
    });
  }

  /**
   * Deletes one key from one storage area.
   * @returns {Promise<{ok: boolean, reason?: string}>} never rejects
   */
  function areaRemove(area, key) {
    return new Promise(function (resolve) {
      var settled = false;
      function done(ok, reason) {
        if (settled) return;
        settled = true;
        resolve({ ok: ok, reason: reason });
      }
      function report() {
        var lastError = global.chrome && global.chrome.runtime && global.chrome.runtime.lastError;
        if (lastError && lastError.message) done(false, lastError.message);
        else done(true);
      }
      try {
        var maybePromise = area.remove(key, report);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(
            function () { done(true); },
            function (err) { done(false, (err && err.message) || 'remove-failed'); }
          );
        }
      } catch (err) {
        done(false, (err && err.message) || 'remove-threw');
      }
    });
  }

  /**
   * The prompt the button should send: the stored one when present, otherwise
   * the default. Never rejects — a broken storage layer must not break the
   * button.
   * @returns {Promise<string>}
   */
  async function getPrompt() {
    var fallback = defaultPrompt();
    var storage = storageApi();
    if (!storage) return fallback;

    var areas = config().STORAGE_AREAS || ['sync', 'local'];
    var key = config().STORAGE_KEY || 'prompt';
    for (var i = 0; i < areas.length; i += 1) {
      /* eslint-disable no-await-in-loop */
      var stored = await areaGet(storage[areas[i]], key);
      var resolved = resolvePrompt(stored, '');
      if (resolved !== '') return resolved;
    }
    return fallback;
  }

  /**
   * Saves the user's prompt. Unlike reading, writing must not fail silently:
   * the options page shows the reason, so the user knows sync refused and
   * nothing was stored.
   *
   * An empty value is not stored — it clears the override instead, so the
   * default is used again.
   *
   * @param {string} value raw textarea value
   * @returns {Promise<{ok: boolean, empty?: boolean, savedIn?: string, reason?: string}>}
   */
  async function savePrompt(value) {
    var text = typeof value === 'string' ? value : '';
    if (text.trim() === '') return clearPrompt();

    var max = config().PROMPT_MAX_LENGTH;
    if (typeof max === 'number' && max > 0 && text.length > max) {
      return { ok: false, reason: 'too-long' };
    }

    var storage = storageApi();
    if (!storage) return { ok: false, reason: 'no-storage' };

    var areas = config().STORAGE_AREAS || ['sync', 'local'];
    var key = config().STORAGE_KEY || 'prompt';
    var firstReason = null;
    for (var i = 0; i < areas.length; i += 1) {
      var area = storage[areas[i]];
      if (!area || typeof area.set !== 'function') continue;
      /* eslint-disable no-await-in-loop */
      var result = await areaSet(area, key, text);
      if (result.ok) {
        // Reading prefers the earlier areas, so a stale value that is still
        // lying there (e.g. an old prompt in sync when sync now refuses the
        // write) must not shadow the value we just stored further down.
        for (var j = 0; j < i; j += 1) {
          /* eslint-disable no-await-in-loop */
          await areaRemove(storage[areas[j]], key);
        }
        return { ok: true, savedIn: areas[i] };
      }
      if (firstReason === null) firstReason = result.reason;
    }
    return { ok: false, reason: firstReason || 'no-storage' };
  }

  /**
   * Removes the user's prompt from every area, so the baked-in default applies
   * again on the next click.
   * @returns {Promise<{ok: boolean, reason?: string}>}
   */
  async function clearPrompt() {
    var storage = storageApi();
    if (!storage) return { ok: false, reason: 'no-storage' };

    var areas = config().STORAGE_AREAS || ['sync', 'local'];
    var key = config().STORAGE_KEY || 'prompt';
    var firstReason = null;
    var anyDone = false;
    for (var i = 0; i < areas.length; i += 1) {
      var area = storage[areas[i]];
      if (!area || typeof area.remove !== 'function') continue;
      /* eslint-disable no-await-in-loop */
      var result = await areaRemove(area, key);
      if (result.ok) anyDone = true;
      else if (firstReason === null) firstReason = result.reason;
    }
    return anyDone ? { ok: true, empty: true } : { ok: false, reason: firstReason || 'no-storage' };
  }

  /**
   * Watch for changes made on the options page so the next click already uses
   * the new prompt. No-op when chrome.storage is unavailable.
   * @param {(prompt: string) => void} listener
   */
  function onPromptChanged(listener) {
    var storage = storageApi();
    if (!storage || !storage.onChanged || typeof storage.onChanged.addListener !== 'function') {
      return false;
    }
    var key = config().STORAGE_KEY || 'prompt';
    storage.onChanged.addListener(function (changes) {
      if (!changes || !Object.prototype.hasOwnProperty.call(changes, key)) return;
      var change = changes[key] || {};
      listener(resolvePrompt(change.newValue, defaultPrompt()));
    });
    return true;
  }

  global.chatProvokerStorage = {
    DEFAULT_PROMPT: defaultPrompt(),
    resolvePrompt: resolvePrompt,
    getPrompt: getPrompt,
    savePrompt: savePrompt,
    clearPrompt: clearPrompt,
    onPromptChanged: onPromptChanged,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
