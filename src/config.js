/**
 * Shared constants for the content script.
 *
 * Loaded first: every other module reads `globalThis.chatProvokerConfig`.
 * Classic script (no modules) because MV3 content scripts are concatenated
 * classic scripts in one isolated world.
 */
(function initConfig(global) {
  'use strict';

  /**
   * The prompt baked into the code. Used whenever chrome.storage holds
   * nothing (or only whitespace). See item 5 of the task and the follow-up
   * settings task, which may override it from the options page.
   * @type {string}
   */
  var DEFAULT_PROMPT = 'Разве я просил тебя об этом где-то?';

  global.chatProvokerConfig = Object.freeze({
    DEFAULT_PROMPT: DEFAULT_PROMPT,

    /** chrome.storage key that holds the user's own prompt. */
    STORAGE_KEY: 'prompt',

    /** Longest prompt the settings page accepts. Keeps a Cyrillic prompt well
     *  inside the chrome.storage.sync per-item quota (8 KB, UTF-8 counted),
     *  and the page falls back to chrome.storage.local when sync refuses. */
    PROMPT_MAX_LENGTH: 2000,

    /** Storage areas read in this order; the first hit wins. */
    STORAGE_AREAS: ['sync', 'local'],

    /** DOM ids of the floating widget. */
    ROOT_ID: 'chat-provoker-root',
    BUTTON_ID: 'chat-provoker-button',

    /** Button artwork, relative to the extension root. Converted 1:1 from
     *  the supplied .tif — never redrawn, never resized. */
    BUTTON_IMAGE: 'src/button/button.png',

    /** Tooltip / accessible name of the floating button. */
    BUTTON_LABEL: 'Разве я просил тебя об этом где-то?',

    /** How long to wait after inserting before looking for the Send button:
     *  React/Vue apps enable it only after they re-render. */
    SEND_DELAY_MS: 60,

    /** Re-arm delay of the floating button, so an impatient double click
     *  cannot push the same prompt twice. */
    CLICK_REARM_MS: 1200,

    /** Highest practical stacking order, so the widget stays on top. */
    Z_INDEX: 2147483000,
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
