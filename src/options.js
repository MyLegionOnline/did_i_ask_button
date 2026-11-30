/**
 * Settings page: show the prompt the button currently sends, let the user
 * rewrite it, and fall back to the baked-in default when storage is emptied.
 *
 * Runs on an ordinary extension page (chrome-extension://…/src/options.html),
 * so chrome.storage is available when the page is opened from chrome://extensions
 * → «Параметры расширения». The page shows an explicit error instead of silently
 * pretending to save when storage is missing or refuses the write.
 */
(function initOptions(global) {
  'use strict';

  var doc = global.document;

  /** French-free explanation for the reasons storage.js can return. */
  var REASONS = {
    'no-storage': 'Хранилище расширения недоступно. Откройте страницу через chrome://extensions → «Параметры расширения».',
    'too-long': 'Промпт слишком длинный. Сократите его и попробуйте снова.',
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

  function reasonText(reason) {
    return REASONS[reason] || ('Не удалось выполнить: ' + (reason || 'неизвестная ошибка'));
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
        setStatus('Не удалось прочитать промпт: ' + (err && err.message), 'error');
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
          setStatus('Пустой промпт не сохранён: используется стандартный текст.', 'ok');
          return true;
        }
        setStatus(
          result.savedIn === 'local' ? 'Промпт сохранён (chrome.storage.local).' : 'Промпт сохранён.',
          'ok'
        );
        return true;
      })
      .catch(function (err) {
        setStatus('Не удалось сохранить промпт: ' + (err && err.message), 'error');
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
        setStatus('Хранилище очищено: снова используется стандартный промпт.', 'ok');
        return true;
      })
      .catch(function (err) {
        setStatus('Не удалось очистить хранилище: ' + (err && err.message), 'error');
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
