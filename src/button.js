/**
 * The floating button: a fixed image in the top-right corner of the chat page.
 *
 * Clicking it performs the whole action. It never opens a popup, a new tab or
 * a new window — everything happens on the chat page itself.
 */
(function initButton(global) {
  'use strict';

  /** Short throttle so a double click cannot fire two sends. */
  function rearmMs() {
    var configured = config().CLICK_REARM_MS;
    return typeof configured === 'number' && configured >= 0 ? configured : 1200;
  }

  function config() {
    return global.chatProvokerConfig || {};
  }

  /** Resolves the packaged artwork URL, or null outside an extension. */
  function defaultImageUrl(globalObj) {
    var api = globalObj.chrome;
    if (api && api.runtime && typeof api.runtime.getURL === 'function') {
      try {
        return api.runtime.getURL(config().BUTTON_IMAGE || 'src/button/button.png');
      } catch (err) {
        return null;
      }
    }
    return null;
  }

  /**
   * Inject the floating widget, once.
   * @param {object} options
   * @param {Document} [options.doc]          document to mount into
   * @param {object}   [options.global]       window-like object
   * @param {string}   [options.imageUrl]     override for the artwork URL
   * @param {string}   [options.label]        accessible name / tooltip
   * @param {Function} [options.onActivate]   called on click
   * @returns {{root: Element, button: Element}|null}
   */
  function mount(options) {
    var opts = options || {};
    var globalObj = opts.global || global;
    var doc = opts.doc || globalObj.document;
    var cfg = config();

    if (!doc || !doc.body) return null;

    var existingId = cfg.ROOT_ID || 'chat-provoker-root';
    var existing = doc.getElementById(existingId);
    if (existing) {
      return { root: existing, button: doc.getElementById(cfg.BUTTON_ID || 'chat-provoker-button') };
    }

    var imageUrl = opts.imageUrl || defaultImageUrl(globalObj);
    var root = doc.createElement('div');
    root.id = existingId;
    root.className = 'chat-provoker';
    root.setAttribute('data-chat-provoker', 'root');
    root.style.zIndex = String(cfg.Z_INDEX || 2147483000);

    var button = doc.createElement('button');
    button.id = cfg.BUTTON_ID || 'chat-provoker-button';
    button.className = 'chat-provoker__button';
    button.type = 'button';
    button.title = opts.label || cfg.BUTTON_LABEL || '';
    button.setAttribute('aria-label', opts.label || cfg.BUTTON_LABEL || '');
    button.setAttribute('data-chat-provoker', 'button');

    var image = doc.createElement('img');
    image.className = 'chat-provoker__image';
    image.alt = opts.label || cfg.BUTTON_LABEL || '';
    image.draggable = false;
    if (imageUrl) image.src = imageUrl;

    button.appendChild(image);
    root.appendChild(button);

    // Swallow the event so the page's own click/selection handlers never see it.
    ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'].forEach(function (type) {
      root.addEventListener(type, function (event) {
        event.stopPropagation();
      });
    });

    var busy = false;
    var rearmTimer = null;
    var activate = typeof opts.onActivate === 'function' ? opts.onActivate : function () {};

    function release() {
      if (rearmTimer !== null) {
        globalObj.clearTimeout(rearmTimer);
        rearmTimer = null;
      }
      busy = false;
    }

    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (busy) return;
      busy = true;
      rearmTimer = globalObj.setTimeout(release, rearmMs());

      Promise.resolve()
        .then(function () {
          return activate();
        })
        .then(function (result) {
          // A failed action is reported as {ok:false} rather than thrown; it
          // must not lock the user out for the whole re-arm window.
          if (result && result.ok === false) release();
        })
        .catch(function (err) {
          // Same for a thrown error: say what went wrong, keep the button usable.
          console.warn('[chat-provoker] action failed', err);
          release();
        });
    });

    var target = doc.body || doc.documentElement;
    target.appendChild(root);

    return { root: root, button: button };
  }

  global.chatProvokerButton = { mount: mount };
})(typeof globalThis !== 'undefined' ? globalThis : this);
