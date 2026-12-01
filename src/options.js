/**
 * Settings page: show the prompt the button currently sends, let the user
 * rewrite it, and fall back to the baked-in default when storage is emptied.
 *
 * Runs on an ordinary extension page (chrome-extension://…/src/options.html),
 * so chrome.storage is available when the page is opened from chrome://extensions
 * → "Extension options". The page shows an explicit error instead of silently
 * pretending to save when storage is missing or refuses the write.
 */
(function initOptions(global) {
  'use strict';

  var doc = global.document;

  /** User-facing text for every reason storage.js can return. */
  var REASONS = {
    'no-storage': 'Extension storage is unavailable. Open this page from chrome://extensions → "Extension options".',
  };

  function config() {
    return global.chatProvokerConfig || {};
  }

  function storage() {
    return global.chatProvokerStorage || null;
  }

  function byId(id) {
    return doc ? doc.getElementById(id) : null;
  }

  /** The accepted prompt length, so the error message can name the real limit. */
  function maxLength() {
    var max = config().PROMPT_MAX_LENGTH;
    return typeof max === 'number' && max > 0 ? max : 0;
  }

  function reasonText(reason) {
    if (reason === 'too-long') {
      var max = maxLength();
      return max
        ? 'The prompt is too long: the limit is ' + max + ' characters. Shorten it and try again.'
        : 'The prompt is too long. Shorten it and try again.';
    }
    return REASONS[reason] || ('Could not complete the action: ' + (reason || 'unknown error'));
  }

  function setStatus(text, kind) {
    var node = byId('status');
    if (!node) return;
    node.textContent = text;
    if (kind) node.setAttribute('data-kind', kind);
    else node.removeAttribute('data-kind');
  }

  function defaultPrompt() {
    var cfg = config();
    return cfg.DEFAULT_PROMPT || (storage() && storage().DEFAULT_PROMPT) || '';
  }

  /** Shows the prompt the next click would send (stored one, else the default). */
  function load() {
    var api = storage();
    if (!api || typeof api.getPrompt !== 'function') {
      byId('prompt').value = defaultPrompt();
      setStatus(reasonText('no-storage'), 'error');
      return Promise.resolve(false);
    }
    return Promise.resolve()
      .then(function () {
        return api.getPrompt();
      })
      .then(function (prompt) {
        byId('prompt').value = prompt;
        setStatus('', null);
        return true;
      })
      .catch(function (err) {
        byId('prompt').value = defaultPrompt();
        setStatus('Could not read the prompt: ' + (err && err.message), 'error');
        return false;
      });
  }

  function onSave(event) {
    if (event) event.preventDefault();
    var api = storage();
    var value = byId('prompt').value;
    if (!api || typeof api.savePrompt !== 'function') {
      setStatus(reasonText('no-storage'), 'error');
      return Promise.resolve(false);
    }
    return Promise.resolve()
      .then(function () {
        return api.savePrompt(value);
      })
      .then(function (result) {
        if (!result || result.ok !== true) {
          setStatus(reasonText(result && result.reason), 'error');
          return false;
        }
        if (result.empty) {
          byId('prompt').value = defaultPrompt();
          setStatus('Empty prompt was not saved: the default text is used instead.', 'ok');
          return true;
        }
        setStatus(
          result.savedIn === 'local' ? 'Prompt saved (chrome.storage.local).' : 'Prompt saved.',
          'ok'
        );
        return true;
      })
      .catch(function (err) {
        setStatus('Could not save the prompt: ' + (err && err.message), 'error');
        return false;
      });
  }

  function onReset(event) {
    if (event) event.preventDefault();
    var api = storage();
    if (!api || typeof api.clearPrompt !== 'function') {
      setStatus(reasonText('no-storage'), 'error');
      return Promise.resolve(false);
    }
    return Promise.resolve()
      .then(function () {
        return api.clearPrompt();
      })
      .then(function (result) {
        if (!result || result.ok !== true) {
          setStatus(reasonText(result && result.reason), 'error');
          return false;
        }
        byId('prompt').value = defaultPrompt();
        setStatus('Storage cleared: the default prompt is used again.', 'ok');
        return true;
      })
      .catch(function (err) {
        setStatus('Could not clear the storage: ' + (err && err.message), 'error');
        return false;
      });
  }

  function start() {
    var hint = byId('default-prompt');
    if (hint) hint.textContent = defaultPrompt();

    var form = byId('prompt-form');
    if (form && typeof form.addEventListener === 'function') {
      form.addEventListener('submit', onSave);
    }
    var reset = byId('reset');
    if (reset && typeof reset.addEventListener === 'function') {
      reset.addEventListener('click', onReset);
    }
    load();
  }

  global.chatProvokerOptions = {
    load: load,
    onSave: onSave,
    onReset: onReset,
  };

  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
