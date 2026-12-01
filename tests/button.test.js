'use strict';
/**
 * The floating button: it is rendered from the packaged artwork, pinned to the
 * top-right corner, and one click runs the action without opening anything.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { createPage, loadModules } = require('./helpers/dom');

// Kept in sync with the String.raw [...].join('\n') array in src/config.js — the
// default prompt the extension ships (R-002).
const DEFAULT = [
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

/** Waits until `predicate()` is true (or the deadline passes). */
async function waitFor(predicate, { timeout = 2000, step = 5 } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => setTimeout(resolve, step));
  }
  return predicate();
}

/** Content script on its own page, with a stubbed chrome.runtime.getURL. */
function setup(url, html) {
  const page = createPage({ url, html });
  page.window.chrome = {
    runtime: { getURL: (path) => `chrome-extension://abc123/${path}` },
    storage: {
      sync: { get: (keys, cb) => cb({}) },
      local: { get: (keys, cb) => cb({}) },
    },
  };
  loadModules(page);
  return page;
}

/** Counts clicks that reached `element` (bubbling included). */
function countClicks(window, element) {
  let clicks = 0;
  window.document.addEventListener('click', (event) => {
    if (event.target === element || element.contains(event.target)) clicks += 1;
  });
  return () => clicks;
}

test('the button is mounted on load, once, with no extra user action', () => {
  const { window } = setup(
    'https://chatgpt.com/',
    '<div id="prompt-textarea" contenteditable="true"></div><button data-testid="send-button"></button>'
  );
  const roots = window.document.querySelectorAll('#chat-provoker-root');
  assert.equal(roots.length, 1, 'exactly one widget');
  assert.ok(window.document.querySelector('#chat-provoker-button'), 'button exists');
  assert.equal(window.document.querySelectorAll('#chat-provoker-root button').length, 1);
});

test('the button renders the packaged PNG artwork at its intrinsic size', () => {
  const { window } = setup('https://claude.ai/', '<div class="ProseMirror" contenteditable="true"></div>');
  const image = window.document.querySelector('#chat-provoker-button img');
  assert.ok(image, 'the button is an image button');
  assert.equal(image.getAttribute('src'), 'chrome-extension://abc123/src/button/button.png');
  assert.equal(image.alt.length > 0, true, 'accessible name');
  assert.equal(image.getAttribute('draggable'), 'false', 'the artwork is not draggable');
});

test('the extension is inert on unsupported pages', () => {
  const { window } = setup('https://example.com/', '<textarea></textarea>');
  assert.equal(window.document.querySelector('#chat-provoker-root'), null);
});

test('one click inserts the prompt and submits it without opening any window', async () => {
  const { window } = setup(
    'https://chat.deepseek.com/',
    '<textarea id="chat-input"></textarea><button aria-label="Send"></button>'
  );

  const sendButton = window.document.querySelector('button[aria-label="Send"]');
  const sendClicks = countClicks(window, sendButton);

  // Nothing may open a popup, a tab or a window (R-007 / NG-001).
  window.open = () => { throw new Error('window.open must not be called'); };

  const textarea = window.document.getElementById('chat-input');
  let inputEvents = 0;
  textarea.addEventListener('input', () => { inputEvents += 1; });

  window.document.querySelector('#chat-provoker-button').click();
  await waitFor(() => sendClicks() > 0);

  assert.equal(textarea.value, 'Разве я просил тебя об этом где-то?', 'prompt inserted');
  assert.equal(inputEvents, 1, 'React saw an input event');
  assert.equal(sendClicks(), 1, 'message sent by the extension, no manual Send');
  assert.equal(window.document.querySelectorAll('a[target]').length, 0, 'no link/target was added');
  assert.equal(window.document.querySelectorAll('#chat-provoker-root').length, 1, 'no second window/widget');
});

test('the click action is throttled so a double click cannot send twice', async () => {
  const { window } = setup(
    'https://chat.deepseek.com/',
    '<textarea id="chat-input"></textarea><button aria-label="Send"></button>'
  );
  const sendButton = window.document.querySelector('button[aria-label="Send"]');
  const sendClicks = countClicks(window, sendButton);

  const button = window.document.querySelector('#chat-provoker-button');
  button.click();
  button.click();
  button.click();
  await waitFor(() => sendClicks() > 0);
  await new Promise((resolve) => setTimeout(resolve, 50));

  assert.equal(sendClicks(), 1, 'only the first click acted');
});

test('a failure inside the action is reported and does not wedge the button', async () => {
  const { window } = setup('https://chat.deepseek.com/', '<p>no composer yet</p>');

  const warnings = [];
  window.console.warn = (...args) => warnings.push(args.join(' '));

  const button = window.document.querySelector('#chat-provoker-button');
  button.click();
  await waitFor(() => warnings.length > 0);

  assert.ok(warnings.some((line) => line.includes('no-input')), 'the reason is logged');

  // Once a composer appears the very next click works again.
  window.document.body.insertAdjacentHTML('beforeend', '<textarea id="chat-input"></textarea><button aria-label="Send"></button>');
  button.click();
  const textarea = window.document.getElementById('chat-input');
  await waitFor(() => textarea.value !== '');
  assert.equal(textarea.value, 'Разве я просил тебя об этом где-то?');
});
