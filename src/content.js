/**
 * Content-script entry point.
 *
 * Wires the three parts together: the platform adapter for the current host,
 * the floating button, and the stored prompt. Runs on every supported chat
 * page and shows the button with no further user action.
 */
(function initContentScript(global) {
  'use strict';

  var cfg = global.chatProvokerConfig;
  var platforms = global.chatProvokerPlatforms;
  var editor = global.chatProvokerEditor;
  var storage = global.chatProvokerStorage;
  var button = global.chatProvokerButton;

  if (!cfg || !platforms || !editor || !storage || !button) {
    console.warn('[chat-provoker] modules missing, aborting');
    return;
  }

  var platform = platforms.findPlatform(global.location && global.location.hostname);
  if (!platform) return; // fail closed: never touch an unsupported page

  /** Read the prompt and perform the click action. */
  async function activate() {
    var prompt = await storage.getPrompt();
    var result = await editor.sendPrompt(prompt, {
      platform: platform,
      global: global,
      root: global.document,
      delayMs: cfg.SEND_DELAY_MS,
    });
    if (!result.ok) {
      console.warn('[chat-provoker] could not insert or send the prompt:', result.reason);
    }
    return result;
  }

  function start() {
    button.mount({
      doc: global.document,
      global: global,
      onActivate: activate,
    });
  }

  if (global.document.readyState === 'loading') {
    global.document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
