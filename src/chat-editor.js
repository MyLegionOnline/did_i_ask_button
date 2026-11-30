/**
 * Insert a prompt into the chat composer and submit it — no user interaction
 * beyond the single click on the floating button.
 *
 * Every function takes its environment explicitly (`options.global`,
 * `options.root`) so the logic is unit-testable in a bare DOM.
 */
(function initChatEditor(global) {
  'use strict';

  /** Events that make a framework-delegated click look like a real one. */
  var CLICK_SEQUENCE = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];

  /** Last-resort selectors, used after a platform's own selectors. */
  var GENERIC_INPUT_SELECTORS = [
    'textarea:not([readonly]):not([disabled])',
    'input[type="text"]:not([readonly]):not([disabled])',
    '[contenteditable="true"]',
  ];

  var GENERIC_SEND_SELECTORS = [
    'button[type="submit"]',
    'button[aria-label*="Send"]',
    'button[aria-label*="send"]',
    'button[data-testid*="send"]',
    'button[class*="send"]',
    'div[role="button"][aria-label*="Send"]',
  ];

  function isDisabled(element) {
    if (!element) return true;
    if (element.disabled === true) return true;
    if (typeof element.getAttribute !== 'function') return false;
    return (
      element.getAttribute('aria-disabled') === 'true' ||
      element.getAttribute('data-disabled') === 'true'
    );
  }

  /**
   * A layout box is nice to have but not required: jsdom reports 0x0 for
   * everything and some composers stay hidden until focused.
   */
  function hasLayoutBox(element) {
    if (typeof element.getBoundingClientRect !== 'function') return true;
    var rect = element.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) return true;
    if (typeof element.getClientRects === 'function' && element.getClientRects().length > 0) {
      return true;
    }
    return false;
  }

  function isUsable(element) {
    return Boolean(element) && element.isConnected !== false && !isDisabled(element);
  }

  /**
   * First usable element among `selectors`, preferring one that occupies
   * layout space; falls back to the first usable element when nothing has a box.
   */
  function pickElement(root, selectors) {
    var candidates = [];
    selectors.forEach(function (selector) {
      var nodes;
      try {
        nodes = root.querySelectorAll(selector);
      } catch (err) {
        return; // ignore selectors the browser rejects
      }
      Array.prototype.forEach.call(nodes, function (node) {
        candidates.push(node);
      });
    });
    var i;
    for (i = 0; i < candidates.length; i += 1) {
      if (isUsable(candidates[i]) && hasLayoutBox(candidates[i])) return candidates[i];
    }
    for (i = 0; i < candidates.length; i += 1) {
      if (isUsable(candidates[i])) return candidates[i];
    }
    return null;
  }

  /** The chat composer for a platform (or a generic fallback). */
  function findInputElement(root, platform) {
    var selectors = ((platform && platform.input) || []).concat(GENERIC_INPUT_SELECTORS);
    return pickElement(root, selectors);
  }

  /** The Send button for a platform (or a generic fallback). */
  function findSendButton(root, platform) {
    var selectors = ((platform && platform.send) || []).concat(GENERIC_SEND_SELECTORS);
    return pickElement(root, selectors);
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /** Rich editors (Lexical, Quill) expect one paragraph per line. */
  function toParagraphHtml(text) {
    return String(text)
      .split('\n')
      .map(function (line) {
        return line ? '<p>' + escapeHtml(line) + '</p>' : '<p><br></p>';
      })
      .join('');
  }

  /** Fill a real <textarea>/<input> so React's onChange fires. */
  function setNativeValue(element, value, globalObj) {
    var proto =
      element.tagName === 'INPUT' && globalObj.HTMLInputElement
        ? globalObj.HTMLInputElement.prototype
        : globalObj.HTMLTextAreaElement && globalObj.HTMLTextAreaElement.prototype;
    if (proto) {
      var descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
      if (descriptor && typeof descriptor.set === 'function') {
        descriptor.set.call(element, value);
        return true;
      }
    }
    element.value = value;
    return false;
  }

  function emitInput(element, text, globalObj) {
    var InputEventCtor = globalObj.InputEvent || globalObj.Event;
    var EventCtor = globalObj.Event;
    element.dispatchEvent(
      new InputEventCtor('input', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text,
      })
    );
    element.dispatchEvent(new EventCtor('change', { bubbles: true }));
  }

  function selectionOf(element, globalObj) {
    if (typeof globalObj.getSelection === 'function') return globalObj.getSelection();
    var doc = element.ownerDocument;
    return doc && typeof doc.getSelection === 'function' ? doc.getSelection() : null;
  }

  function selectAll(element, globalObj) {
    if (typeof element.focus === 'function') element.focus();
    var doc = element.ownerDocument;
    var selection = selectionOf(element, globalObj);
    if (!selection || !doc || typeof doc.createRange !== 'function') return false;
    var range = doc.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }

  function caretToEnd(element, globalObj) {
    var doc = element.ownerDocument;
    var selection = selectionOf(element, globalObj);
    if (!selection || !doc || typeof doc.createRange !== 'function') return false;
    var range = doc.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }

  /**
   * ProseMirror tracks its own document model, so writing innerHTML leaves the
   * editor state empty. execCommand('insertText') goes through the browser's
   * editing pipeline and keeps the model in sync.
   */
  function insertViaExecCommand(element, text, globalObj) {
    var doc = element.ownerDocument;
    if (!doc || typeof doc.execCommand !== 'function') return false;
    selectAll(element, globalObj);
    try {
      return doc.execCommand('insertText', false, text) === true;
    } catch (err) {
      return false;
    }
  }

  function insertIntoTextField(element, text, globalObj) {
    setNativeValue(element, text, globalObj);
    if (typeof element.setSelectionRange === 'function') {
      try {
        element.setSelectionRange(text.length, text.length);
      } catch (err) {
        /* not a selectable input type — harmless */
      }
    }
    emitInput(element, text, globalObj);
  }

  function insertIntoRichEditor(element, text, globalObj) {
    element.innerHTML = toParagraphHtml(text);
    if (element.classList && typeof element.classList.remove === 'function') {
      element.classList.remove('ql-blank');
    }
    caretToEnd(element, globalObj);
    emitInput(element, text, globalObj);
  }

  /**
   * Insert `text` into the composer.
   * @returns {{ok: boolean, mode?: string, element?: Element, reason?: string}}
   */
  function insertPrompt(text, options) {
    var opts = options || {};
    var globalObj = opts.global || global;
    var root = opts.root || globalObj.document;
    var platform = opts.platform || null;
    var value = typeof text === 'string' ? text : '';

    if (value.trim() === '') return { ok: false, reason: 'empty-prompt' };

    var element = opts.element || findInputElement(root, platform);
    if (!element) return { ok: false, reason: 'no-input' };

    var tag = element.tagName;
    if (tag === 'TEXTAREA' || tag === 'INPUT') {
      insertIntoTextField(element, value, globalObj);
      return { ok: true, mode: 'value', element: element };
    }

    if (platform && platform.editor === 'prosemirror' && insertViaExecCommand(element, value, globalObj)) {
      // Browsers raise their own input event for execCommand, but not through
      // every code path; the task requires that event, so make sure it happens
      // (a duplicate is harmless for the editor's listeners).
      emitInput(element, value, globalObj);
      return { ok: true, mode: 'execCommand', element: element };
    }

    try {
      insertIntoRichEditor(element, value, globalObj);
    } catch (err) {
      return { ok: false, reason: 'insert-failed', element: element };
    }
    return { ok: true, mode: 'html', element: element };
  }

  /** Dispatch a full pointer+mouse click; React listens on the document root. */
  function clickElement(element, globalObj) {
    var MouseEventCtor = globalObj.MouseEvent || globalObj.Event;
    CLICK_SEQUENCE.forEach(function (type) {
      var event;
      try {
        event = new MouseEventCtor(type, {
          bubbles: true,
          cancelable: true,
          view: globalObj,
          button: 0,
        });
      } catch (err) {
        event = new globalObj.Event(type, { bubbles: true, cancelable: true });
      }
      element.dispatchEvent(event);
    });
    return true;
  }

  /** Enter as a fallback when there is no usable Send button. */
  function pressEnter(element, globalObj) {
    var KeyboardEventCtor = globalObj.KeyboardEvent || globalObj.Event;
    ['keydown', 'keypress', 'keyup'].forEach(function (type) {
      var event;
      try {
        event = new KeyboardEventCtor(type, {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          bubbles: true,
          cancelable: true,
        });
      } catch (err) {
        event = new globalObj.Event(type, { bubbles: true, cancelable: true });
      }
      element.dispatchEvent(event);
    });
    return true;
  }

  /**
   * Submit whatever is already in the composer: click Send when it exists and
   * is enabled, otherwise press Enter in the input.
   * @returns {{ok: boolean, method?: string, reason?: string}}
   */
  function submitPrompt(options) {
    var opts = options || {};
    var globalObj = opts.global || global;
    var root = opts.root || globalObj.document;
    var platform = opts.platform || null;
    var element = opts.element || findInputElement(root, platform);
    if (!element) return { ok: false, reason: 'no-input' };

    var sendButton = findSendButton(root, platform);
    if (sendButton) {
      clickElement(sendButton, globalObj);
      return { ok: true, method: 'send-button' };
    }

    pressEnter(element, globalObj);
    return { ok: true, method: 'enter' };
  }

  function delay(ms, globalObj) {
    return new Promise(function (resolve) {
      (globalObj || global).setTimeout(resolve, ms);
    });
  }

  /**
   * The whole click behaviour: insert the prompt, give the framework a tick to
   * enable Send, then submit.
   * @returns {Promise<{ok: boolean, inserted: boolean, sent: boolean,
   *                    method?: string, reason?: string}>}
   */
  async function sendPrompt(text, options) {
    var opts = options || {};
    var globalObj = opts.global || global;
    var inserted = insertPrompt(text, opts);
    if (!inserted.ok) {
      return { ok: false, inserted: false, sent: false, reason: inserted.reason };
    }

    var delayMs = typeof opts.delayMs === 'number' ? opts.delayMs : 60;
    if (delayMs > 0) await delay(delayMs, globalObj);

    var submitted = submitPrompt({
      global: globalObj,
      root: opts.root,
      platform: opts.platform,
      element: inserted.element,
    });
    if (!submitted.ok) {
      return { ok: false, inserted: true, sent: false, reason: submitted.reason };
    }

    return { ok: true, inserted: true, sent: true, method: submitted.method };
  }

  global.chatProvokerEditor = {
    findInputElement: findInputElement,
    findSendButton: findSendButton,
    insertPrompt: insertPrompt,
    submitPrompt: submitPrompt,
    sendPrompt: sendPrompt,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
