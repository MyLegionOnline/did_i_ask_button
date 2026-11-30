/**
 * Registry of the supported AI chat sites.
 *
 * The host list mirrors the coverage of qhkm/rocketprompt (same eight sites,
 * that is the only thing borrowed from it); the selectors are collected from
 * the live editors. `editor` names the input strategy used by chat-editor.js:
 *
 *   textarea    - real <textarea>/<input>, filled through the native setter
 *   prosemirror - contenteditable driven by ProseMirror (execCommand first)
 *   lexical     - contenteditable driven by Lexical (paragraph HTML)
 *   quill       - contenteditable driven by Quill (paragraph HTML)
 */
(function initPlatforms(global) {
  'use strict';

  var PLATFORMS = [
    {
      id: 'chatgpt',
      label: 'ChatGPT',
      hosts: ['chat.openai.com', 'chatgpt.com'],
      editor: 'prosemirror',
      input: [
        '#prompt-textarea',
        'div[contenteditable="true"]#prompt-textarea',
        'textarea[data-id="root"]',
        'textarea[placeholder*="Send a message"]',
        'textarea[placeholder*="Message ChatGPT"]',
      ],
      send: [
        'button[data-testid="send-button"]',
        '#composer-submit-button',
        'button[aria-label="Send prompt"]',
        'button[aria-label*="Send"]',
      ],
    },
    {
      id: 'claude',
      label: 'Claude',
      hosts: ['claude.ai'],
      editor: 'prosemirror',
      input: [
        'div[contenteditable="true"].ProseMirror',
        'div.ProseMirror[contenteditable="true"]',
        'div[contenteditable="true"][aria-label*="prompt"]',
        'div[contenteditable="true"]',
      ],
      send: [
        'button[aria-label="Send message"]',
        'button[aria-label*="Send"]',
        'button[type="submit"]',
      ],
    },
    {
      id: 'gemini',
      label: 'Google Gemini',
      hosts: ['gemini.google.com'],
      editor: 'quill',
      input: [
        'rich-textarea .ql-editor[contenteditable="true"]',
        '.ql-editor[contenteditable="true"]',
        'div[aria-label*="Enter a prompt"]',
        'div[data-placeholder*="Ask Gemini"]',
      ],
      send: [
        'button.send-button',
        'button[aria-label*="Send"]',
        'button[mattooltip*="Send"]',
      ],
    },
    {
      id: 'perplexity',
      label: 'Perplexity',
      hosts: ['perplexity.ai'],
      editor: 'lexical',
      input: [
        '#ask-input[contenteditable="true"]',
        'div[data-lexical-editor="true"]',
        'div[contenteditable="true"][role="textbox"]',
        'textarea[placeholder*="Ask"]',
      ],
      send: [
        'button[aria-label="Submit"]',
        'button[aria-label*="Submit"]',
        'button[data-testid="submit-button"]',
        'button[type="submit"]',
      ],
    },
    {
      id: 'deepseek',
      label: 'DeepSeek',
      hosts: ['chat.deepseek.com'],
      editor: 'textarea',
      input: [
        'textarea#chat-input',
        'textarea[placeholder*="Message"]',
        '.ds-input textarea',
        'textarea',
      ],
      send: [
        'div[role="button"][aria-label*="Send"]',
        'button[aria-label*="Send"]',
        'div[class*="send"] [role="button"]',
      ],
    },
    {
      id: 'qwen',
      label: 'Qwen / Tongyi',
      hosts: ['chat.qwen.ai', 'tongyi.aliyun.com'],
      editor: 'textarea',
      input: [
        'textarea#chat-input',
        'textarea.text-area-box-web',
        'textarea[placeholder*="How can I help"]',
        'textarea[placeholder*="help you today"]',
        'textarea',
      ],
      send: [
        '#send-message-button',
        'button#send-message-button',
        'button[aria-label*="Send"]',
        'div[id*="send"][role="button"]',
      ],
    },
    {
      id: 'kimi',
      label: 'Kimi',
      hosts: ['kimi.com', 'kimi.moonshot.cn'],
      editor: 'lexical',
      input: [
        '.chat-input-editor[contenteditable="true"]',
        'div[data-lexical-editor="true"][role="textbox"]',
        'div[contenteditable="true"].chat-input-editor',
        'div[contenteditable="true"]',
      ],
      send: [
        'div[class*="send-button"]',
        'button[aria-label*="Send"]',
        'button[class*="send"]',
      ],
    },
    {
      id: 'zai',
      label: 'Z.ai',
      hosts: ['chat.z.ai'],
      editor: 'textarea',
      input: [
        'textarea#chat-input',
        '#chat-input',
        'textarea[placeholder*="How can I help"]',
        'textarea[placeholder*="help you today"]',
        'textarea',
      ],
      send: [
        '#send-message-button',
        'button[aria-label*="Send"]',
        'button[type="submit"]',
      ],
    },
  ];

  /** Lowercases a hostname and drops the leading "www.". */
  function normalizeHost(hostname) {
    return String(hostname == null ? '' : hostname)
      .trim()
      .toLowerCase()
      .replace(/^www\./, '');
  }

  /**
   * @param {string} hostname
   * @returns {object|null} the platform entry for a hostname, or null.
   */
  function findPlatform(hostname) {
    var host = normalizeHost(hostname);
    if (!host) return null;
    for (var i = 0; i < PLATFORMS.length; i += 1) {
      if (PLATFORMS[i].hosts.indexOf(host) !== -1) return PLATFORMS[i];
    }
    return null;
  }

  /** True when the extension has an adapter for this hostname. */
  function isSupportedHost(hostname) {
    return findPlatform(hostname) !== null;
  }

  /** Every hostname the extension answers to, normalized, without dupes. */
  function supportedHosts() {
    var seen = {};
    var result = [];
    PLATFORMS.forEach(function (platform) {
      platform.hosts.forEach(function (host) {
        var normalized = normalizeHost(host);
        if (!seen[normalized]) {
          seen[normalized] = true;
          result.push(normalized);
        }
      });
    });
    return result;
  }

  global.chatProvokerPlatforms = {
    PLATFORMS: PLATFORMS,
    normalizeHost: normalizeHost,
    findPlatform: findPlatform,
    isSupportedHost: isSupportedHost,
    supportedHosts: supportedHosts,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
