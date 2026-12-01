'use strict';
/**
 * Insert + submit logic for each editor strategy.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { createPage, loadModules } = require('./helpers/dom');

// A multi-line prompt, matching the shipped default (R-002): the editor must
// carry the newlines through every strategy verbatim.
const PROMPT = [
  'STOP. Your last response does not meet my expectations.',
  'Do not guess what I meant, and do not generate new outputs based on assumptions.',
  'Follow this algorithm strictly:',
  '1. Briefly acknowledge that the current output is incorrect.',
  '2. Ask me exactly 3 specific clarifying questions to determine:',
  'a) My actual goal.',
  'b) What exactly was flawed in your approach or previous response.',
  '3. Stop and wait for my answers. Do not take any further action on the task or generate any new content until I reply.',
  'Ask these questions right now.',
].join('\n');

/** A page with the modules loaded and the host's platform adapter resolved. */
function setup(url, html) {
  const page = createPage({ url, html });
  loadModules(page, ['src/config.js', 'src/platforms.js', 'src/chat-editor.js']);
  const platform = page.window.chatProvokerPlatforms.findPlatform(new URL(url).hostname);
  return { ...page, editor: page.window.chatProvokerEditor, platform };
}

/**
 * Counts input/change/Enter on `element`, and clicks that originate on it.
 * `clicks` is counted once per event at the document level (react-like) and
 * only when the event really came from this element.
 */
function instrument(window, element) {
  const seen = { input: [], change: [], clicks: 0, keys: [] };
  element.addEventListener('input', (event) => seen.input.push(event));
  element.addEventListener('change', () => seen.change.push(true));
  element.addEventListener('keydown', (event) => seen.keys.push(event.key));
  window.document.addEventListener('click', (event) => {
    const target = event.target;
    if (target === element || (element.contains && element.contains(target))) seen.clicks += 1;
  });
  return seen;
}

test('ChatGPT: prompt goes into the ProseMirror composer via the editing command and Send is clicked', async () => {
  const { window, editor, platform } = setup(
    'https://chatgpt.com/',
    '<div id="prompt-textarea" contenteditable="true"></div>' +
      '<button data-testid="send-button" aria-label="Send prompt"></button>'
  );

  // jsdom has no editing pipeline: stand in for ProseMirror's insertText.
  let execCalls = 0;
  window.document.execCommand = (command, _ui, value) => {
    execCalls += 1;
    assert.equal(command, 'insertText');
    assert.equal(value, PROMPT);
    window.document.getElementById('prompt-textarea').textContent = value;
    return true;
  };

  const composer = window.document.getElementById('prompt-textarea');
  const sendButton = window.document.querySelector('[data-testid="send-button"]');
  const composerEvents = instrument(window, composer);
  const buttonEvents = instrument(window, sendButton);

  const result = await editor.sendPrompt(PROMPT, { platform, global: window, delayMs: 0 });

  assert.equal(result.ok, true);
  assert.equal(result.inserted, true);
  assert.equal(result.sent, true);
  assert.equal(result.method, 'send-button');
  assert.deepEqual(result.reason, undefined);
  assert.equal(composer.textContent, PROMPT);
  assert.equal(execCalls, 1, 'execCommand path, not innerHTML');
  assert.equal(composerEvents.input.length, 1, 'input event dispatched for React');
  assert.equal(composerEvents.change.length, 1, 'change event dispatched too');
  assert.equal(buttonEvents.clicks, 1, 'the Send button was clicked exactly once');
});

test('textarea sites (DeepSeek/Qwen/Z.ai): native value setter plus input event', async () => {
  for (const [url, markup] of [
    ['https://chat.deepseek.com/', '<textarea id="chat-input"></textarea><button aria-label="Send"></button>'],
    ['https://chat.qwen.ai/', '<textarea id="chat-input"></textarea><button id="send-message-button"></button>'],
    ['https://chat.z.ai/', '<textarea id="chat-input"></textarea><button aria-label="Send"></button>'],
  ]) {
    const { window, editor, platform } = setup(url, markup);
    const textarea = window.document.getElementById('chat-input');
    const send = window.document.querySelector('button');

    // The native setter must be used, otherwise React keeps its own state.
    let nativeSetterUsed = false;
    Object.defineProperty(window.HTMLTextAreaElement.prototype, 'value', {
      configurable: true,
      get() { return textarea.__value; },
      set(value) { nativeSetterUsed = true; textarea.__value = value; },
    });

    const composerEvents = instrument(window, textarea);
    const sendEvents = instrument(window, send);
    const result = await editor.sendPrompt(PROMPT, { platform, global: window, delayMs: 0 });

    assert.equal(result.ok, true, url);
    assert.equal(result.method, 'send-button', url);
    assert.equal(nativeSetterUsed, true, `${url}: native setter path`);
    assert.equal(composerEvents.input.length, 1, `${url}: input event fired`);
    assert.equal(textarea.value, PROMPT, url);
    assert.equal(sendEvents.clicks, 1, `${url}: Send clicked once`);
  }
});

test('Claude: ProseMirror falls back to HTML when execCommand is unavailable', async () => {
  const { window, editor, platform } = setup(
    'https://claude.ai/',
    '<div class="ProseMirror" contenteditable="true"></div><button aria-label="Send message"></button>'
  );
  assert.equal(typeof window.document.execCommand, 'undefined', 'jsdom has no editing pipeline');

  const composer = window.document.querySelector('.ProseMirror');
  const seen = instrument(window, composer);
  const result = await editor.sendPrompt(PROMPT, { platform, global: window, delayMs: 0 });

  assert.equal(result.ok, true);
  assert.equal(result.method, 'send-button');
  assert.equal(composer.querySelector('p').textContent, PROMPT);
  assert.equal(seen.input.length, 1, 'rich editors get exactly one input event');
});

test('Lexical sites (Perplexity, Kimi): one paragraph per line', async () => {
  for (const [url, markup] of [
    ['https://www.perplexity.ai/', '<div id="ask-input" contenteditable="true"></div><button aria-label="Submit"></button>'],
    ['https://kimi.com/', '<div class="chat-input-editor" contenteditable="true"></div><button class="send-button"></button>'],
  ]) {
    const { window, editor, platform } = setup(url, markup);
    const composer = window.document.querySelector('[contenteditable="true"]');
    const result = await editor.sendPrompt('строка 1\nстрока 2', { platform, global: window, delayMs: 0 });

    assert.equal(result.ok, true, url);
    const paragraphs = [...composer.querySelectorAll('p')].map((p) => p.textContent);
    assert.deepEqual(paragraphs, ['строка 1', 'строка 2'], url);
  }
});

test('Gemini: Quill composer gets paragraph HTML and loses ql-blank', async () => {
  const { window, editor, platform } = setup(
    'https://gemini.google.com/app',
    '<rich-textarea><div class="ql-editor ql-blank" contenteditable="true"></div></rich-textarea>' +
      '<button class="send-button"></button>'
  );
  const composer = window.document.querySelector('.ql-editor');
  const result = await editor.sendPrompt(PROMPT, { platform, global: window, delayMs: 0 });

  assert.equal(result.ok, true);
  assert.equal(composer.querySelector('p').textContent, PROMPT);
  assert.equal(composer.classList.contains('ql-blank'), false);
});

test('HTML is escaped — a prompt can never inject markup into the composer', async () => {
  const { window, editor, platform } = setup(
    'https://claude.ai/',
    '<div class="ProseMirror" contenteditable="true"></div><button aria-label="Send message"></button>'
  );
  const composer = window.document.querySelector('.ProseMirror');
  await editor.sendPrompt('<img src=x onerror=alert(1)>', { platform, global: window, delayMs: 0 });

  assert.equal(composer.querySelector('img'), null, 'no element was created');
  assert.equal(composer.querySelector('p').textContent, '<img src=x onerror=alert(1)>');
});

test('without a Send button the prompt is submitted with Enter', async () => {
  const { window, editor, platform } = setup(
    'https://claude.ai/',
    '<div class="ProseMirror" contenteditable="true"></div>'
  );
  const composer = window.document.querySelector('.ProseMirror');
  const seen = instrument(window, composer);

  const result = await editor.sendPrompt(PROMPT, { platform, global: window, delayMs: 0 });

  assert.equal(result.ok, true);
  assert.equal(result.method, 'enter');
  assert.ok(seen.keys.includes('Enter'), 'Enter keydown reached the composer');
});

test('a disabled Send button is skipped in favour of the next usable one', async () => {
  const { window, editor, platform } = setup(
    'https://chat.deepseek.com/',
    '<textarea id="chat-input"></textarea>' +
      '<div role="button" aria-label="Send" aria-disabled="true"></div>' +
      '<button aria-label="Send"></button>'
  );
  const disabled = window.document.querySelector('[aria-disabled="true"]');
  const enabled = window.document.querySelector('button');
  const disabledEvents = instrument(window, disabled);
  const enabledEvents = instrument(window, enabled);

  const result = await editor.sendPrompt(PROMPT, { platform, global: window, delayMs: 0 });

  assert.equal(result.method, 'send-button');
  assert.equal(disabledEvents.clicks, 0, 'the disabled control must never be clicked');
  assert.equal(enabledEvents.clicks, 1);
});

test('failures are reported, never silent: empty prompt and missing composer', async () => {
  const { window, editor, platform } = setup('https://claude.ai/', '<div class="ProseMirror" contenteditable="true"></div>');

  const blank = await editor.sendPrompt('   ', { platform, global: window, delayMs: 0 });
  assert.equal(blank.ok, false);
  assert.equal(blank.reason, 'empty-prompt');
  assert.equal(blank.inserted, false);

  // A page with no composer at all: no crash, explicit reason.
  window.document.body.innerHTML = '<p>loading…</p>';
  const noInput = await editor.sendPrompt(PROMPT, { platform, global: window, delayMs: 0 });
  assert.equal(noInput.ok, false);
  assert.equal(noInput.reason, 'no-input');
});

test('the generic fallback finds a composer on a page whose selectors changed', async () => {
  const { window, editor, platform } = setup(
    'https://claude.ai/',
    '<div class="totally-renamed-composer" contenteditable="true"></div>' +
      '<button type="submit">Отправить</button>'
  );
  const result = await editor.sendPrompt(PROMPT, { platform, global: window, delayMs: 0 });

  assert.equal(result.ok, true);
  assert.equal(result.method, 'send-button');
  assert.equal(window.document.querySelector('[contenteditable="true"]').textContent, PROMPT);
});

test('findInputElement/findSendButton return null instead of throwing on hostile selectors', () => {
  const { window, editor } = setup('https://claude.ai/', '');
  const broken = { input: ['div:'], send: [':::not-a-selector'] };
  assert.equal(editor.findInputElement(window.document, broken), null);
  assert.equal(editor.findSendButton(window.document, broken), null);
});
