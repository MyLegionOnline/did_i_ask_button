'use strict';
/**
 * Settings page: it must show the effective prompt, accept a rewrite, and fall
 * back to the baked-in default once the store is emptied.
 *
 * The page is loaded from the files the real options.html references, in the
 * order it references them, so the tests exercise the shipped page, not a
 * paraphrase of it.
 *
 * The default prompt itself is read from src/config.js instead of being
 * duplicated here: the options page is only responsible for showing whatever
 * the code bakes in, and the copy of that text may change without touching
 * this contract.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ROOT, createPage, loadModules, optionsPageFiles } = require('./helpers/dom');
const { installChromeStorage } = require('./helpers/storage-fake');

const OPTIONS_HTML = 'src/options.html';

/** The prompt baked into the shipped code, read from the shipped config. */
function bakedDefaultPrompt() {
  const page = createPage({ url: 'chrome-extension://abc/src/options.html' });
  page.run('src/config.js');
  return page.window.chatProvokerConfig.DEFAULT_PROMPT;
}

const DEFAULT = bakedDefaultPrompt();

function optionsMarkup() {
  return fs.readFileSync(path.join(ROOT, OPTIONS_HTML), 'utf8');
}

/** The options page with its real markup and its real scripts, in order. */
function setup(initial = {}, options = {}) {
  const page = createPage({
    url: 'chrome-extension://abc/src/options.html',
    html: options.markup === undefined ? optionsMarkup() : options.markup,
  });
  const fake = installChromeStorage(page, { initial, ...options });
  // optionsPageFiles() resolves the <script src> references against the page's
  // own directory, which is how the browser resolves them too.
  optionsPageFiles().forEach((file) => page.run(file));
  return { ...page, areas: fake.areas };
}

/** Lets the pending microtasks of the page settle. */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test('the options page is registered in the manifest and its scripts exist', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.options_ui.page, OPTIONS_HTML);
  assert.equal(manifest.options_ui.open_in_tab, true);
  assert.ok(fs.existsSync(path.join(ROOT, OPTIONS_HTML)), 'options.html exists');
  assert.ok(fs.existsSync(path.join(ROOT, 'src/options.js')), 'options.js exists');
  assert.deepEqual(optionsPageFiles(), ['src/config.js', 'src/storage.js', 'src/options.js']);
});

test('with an empty store the textarea and the hint show the default prompt', async () => {
  const { window } = setup();
  await flush();
  assert.equal(window.document.getElementById('prompt').value, DEFAULT);
  assert.equal(window.document.getElementById('default-prompt').textContent, DEFAULT);
  assert.equal(window.document.getElementById('status').textContent, '');
});

test('with a saved prompt the textarea shows the user version, not the default', async () => {
  const { window } = setup({ sync: { prompt: 'My own version' } });
  await flush();
  assert.equal(window.document.getElementById('prompt').value, 'My own version');
  assert.equal(window.document.getElementById('default-prompt').textContent, DEFAULT);
});

test('saving a rewrite stores it in sync and confirms to the user', async () => {
  const { window, areas } = setup();
  await flush();

  window.document.getElementById('prompt').value = 'My very own version';
  window.document.getElementById('prompt-form').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flush();

  assert.equal(areas.sync.prompt, 'My very own version');
  assert.equal(window.document.getElementById('status').getAttribute('data-kind'), 'ok');
  assert.match(window.document.getElementById('status').textContent, /saved/i);
});

test('reloading the page after saving shows the saved version, and clearing restores the default', async () => {
  const first = setup();
  await flush();
  first.window.document.getElementById('prompt').value = 'My own version';
  first.window.document.getElementById('prompt-form').dispatchEvent(
    new first.window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flush();

  // Same storage, page reopened: the saved prompt is what the button will send.
  const second = setup({ sync: { ...first.areas.sync } });
  await flush();
  assert.equal(second.window.document.getElementById('prompt').value, 'My own version');

  second.window.document.getElementById('reset').click();
  await flush();

  assert.equal(second.areas.sync.prompt, undefined, 'the override was removed from sync');
  assert.equal(second.window.document.getElementById('prompt').value, DEFAULT);
  assert.match(second.window.document.getElementById('status').textContent, /default/i);

  // And a third load really sees the empty store again.
  const third = setup({ sync: { ...second.areas.sync } });
  await flush();
  assert.equal(third.window.document.getElementById('prompt').value, DEFAULT);
});

test('saving a blank value clears the override and says so', async () => {
  const { window, areas } = setup({ sync: { prompt: 'the old one' } });
  await flush();

  window.document.getElementById('prompt').value = '   ';
  window.document.getElementById('prompt-form').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flush();

  assert.equal(areas.sync.prompt, undefined);
  assert.equal(window.document.getElementById('prompt').value, DEFAULT);
  assert.match(window.document.getElementById('status').textContent, /default/i);
});

test('a refused write is reported as an error, never as a silent success', async () => {
  const { window, areas } = setup({}, { failing: { sync: true, local: true } });
  await flush();

  window.document.getElementById('prompt').value = 'will not fit anywhere';
  window.document.getElementById('prompt-form').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flush();

  const status = window.document.getElementById('status');
  assert.equal(status.getAttribute('data-kind'), 'error');
  assert.match(status.textContent, /quota exceeded/);
  assert.equal(areas.sync.prompt, undefined);
});

test('an over-long prompt is refused with a readable message naming the limit', async () => {
  const { window, areas } = setup();
  await flush();

  window.document.getElementById('prompt').value = 'x'.repeat(5000);
  window.document.getElementById('prompt-form').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flush();

  const status = window.document.getElementById('status');
  assert.equal(status.getAttribute('data-kind'), 'error');
  assert.match(status.textContent, /too long/i);
  // The message names the real limit, so the user knows how much to cut.
  assert.match(status.textContent, new RegExp(String(window.chatProvokerConfig.PROMPT_MAX_LENGTH)));
  assert.equal(areas.sync.prompt, undefined);
});

test('without chrome.storage the page still renders the default and refuses to save', async () => {
  const { window, run } = createPage({
    url: 'chrome-extension://abc/src/options.html',
    html: optionsMarkup(),
  });
  ['src/config.js', 'src/storage.js', 'src/options.js'].forEach((file) => run(file));
  await flush();

  // Reading degrades gracefully: no store means the default prompt.
  assert.equal(window.document.getElementById('prompt').value, DEFAULT);
  assert.equal(window.document.getElementById('status').textContent, '');

  // Writing cannot work, and the page says so instead of pretending.
  window.document.getElementById('prompt').value = 'nowhere to save this';
  window.document.getElementById('prompt-form').dispatchEvent(
    new window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flush();

  const status = window.document.getElementById('status');
  assert.equal(status.getAttribute('data-kind'), 'error');
  assert.match(status.textContent, /storage is unavailable/i);
});

test('the page never opens anything and stays a single plain form', () => {
  const markup = optionsMarkup();
  assert.ok(!/<form[^>]+target=/.test(markup), 'no target attribute on the form');
  assert.ok(!/window\.open/.test(fs.readFileSync(path.join(ROOT, 'src/options.js'), 'utf8')));
  assert.equal((markup.match(/<textarea/g) || []).length, 1, 'exactly one prompt field');
});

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

/**
 * The acceptance criterion, end to end: what the settings page saved is exactly
 * what a click on the floating button puts into the chat composer.
 */
test('a prompt saved on the options page is what the button sends in the chat', async () => {
  const options = setup();
  await flush();
  options.window.document.getElementById('prompt').value = 'My prompt version';
  options.window.document.getElementById('prompt-form').dispatchEvent(
    new options.window.Event('submit', { bubbles: true, cancelable: true })
  );
  await flush();
  assert.equal(options.areas.sync.prompt, 'My prompt version');

  // A chat page sharing that store: content script only, no options code.
  const chat = createPage({
    url: 'https://chat.deepseek.com/',
    html: '<textarea id="chat-input"></textarea><button aria-label="Send"></button>',
  });
  installChromeStorage(chat, { initial: { sync: { ...options.areas.sync } } });
  loadModules(chat);

  const textarea = chat.window.document.getElementById('chat-input');
  let sendClicks = 0;
  chat.window.document
    .querySelector('button[aria-label="Send"]')
    .addEventListener('click', () => { sendClicks += 1; });

  chat.window.document.querySelector('#chat-provoker-button').click();
  await waitFor(() => sendClicks > 0);

  assert.equal(textarea.value, 'My prompt version', 'the saved version is sent');
  assert.equal(sendClicks, 1, 'the message went out');
});

test('after the store is cleared the button sends the default again', async () => {
  const options = setup({ sync: { prompt: 'My prompt version' } });
  await flush();
  options.window.document.getElementById('reset').click();
  await flush();
  assert.equal(options.areas.sync.prompt, undefined);

  const chat = createPage({
    url: 'https://chat.deepseek.com/',
    html: '<textarea id="chat-input"></textarea><button aria-label="Send"></button>',
  });
  installChromeStorage(chat, { initial: { sync: { ...options.areas.sync } } });
  loadModules(chat);

  const textarea = chat.window.document.getElementById('chat-input');
  chat.window.document.querySelector('#chat-provoker-button').click();
  await waitFor(() => textarea.value !== '');

  assert.equal(textarea.value, DEFAULT);
});
