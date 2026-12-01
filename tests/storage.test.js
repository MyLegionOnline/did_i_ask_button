'use strict';
/**
 * Storage layer: default prompt, stored prompt, and the fallback chain.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { createPage, loadModules } = require('./helpers/dom');
const { installChromeStorage } = require('./helpers/storage-fake');

/** The prompt the shipped code bakes in (src/config.js owns the wording). */
function bakedDefaultPrompt() {
  const page = createPage({ url: 'https://chatgpt.com/' });
  page.run('src/config.js');
  return page.window.chatProvokerConfig.DEFAULT_PROMPT;
}

const DEFAULT = bakedDefaultPrompt();

/** Loads config + storage with a fake chrome.storage implementation. */
function setup(storageValue, options = {}) {
  const page = createPage({ url: 'https://chatgpt.com/' });
  const areas = options.areas || (storageValue === undefined ? {} : { sync: { prompt: storageValue } });
  const listeners = [];

  page.window.chrome = {
    storage: {
      sync: { get: (keys, cb) => cb(pick(areas.sync, keys)) },
      local: { get: (keys, cb) => cb(pick(areas.local, keys)) },
      onChanged: { addListener: (fn) => listeners.push(fn) },
    },
  };

  function pick(area, keys) {
    const out = {};
    (keys || []).forEach((key) => {
      if (area && Object.prototype.hasOwnProperty.call(area, key)) out[key] = area[key];
    });
    return out;
  }

  loadModules(page, ['src/config.js', 'src/storage.js']);
  return { ...page, storage: page.window.chatProvokerStorage, listeners, areas };
}

test('the storage key and the baked-in default agree with the task wording', () => {
  const page = createPage({ url: 'https://chatgpt.com/' });
  loadModules(page, ['src/config.js', 'src/storage.js']);
  assert.equal(page.window.chatProvokerConfig.DEFAULT_PROMPT, DEFAULT);
  assert.equal(page.window.chatProvokerConfig.STORAGE_KEY, 'prompt');
  assert.equal(page.window.chatProvokerStorage.DEFAULT_PROMPT, DEFAULT);
});

test('an empty store yields the default prompt', async () => {
  const { storage } = setup(undefined);
  assert.equal(await storage.getPrompt(), DEFAULT);
});

test('a saved prompt wins over the default and is returned verbatim', async () => {
  const { storage } = setup('My own prompt');
  assert.equal(await storage.getPrompt(), 'My own prompt');
});

test('blank and non-string stored values fall back to the default', async () => {
  for (const stored of ['', '   ', '\n\t ', null, 42, {}, []]) {
    const { storage } = setup(stored);
    assert.equal(await storage.getPrompt(), DEFAULT, `stored=${JSON.stringify(stored)}`);
  }
});

test('a saved prompt that keeps leading/trailing spaces is not trimmed', async () => {
  const { storage } = setup('  prompt with padding  ');
  assert.equal(await storage.getPrompt(), '  prompt with padding  ');
});

test('sync is preferred, local is used when sync is empty', async () => {
  const syncFirst = setup(undefined, { areas: { sync: { prompt: 'from sync' }, local: { prompt: 'from local' } } });
  assert.equal(await syncFirst.storage.getPrompt(), 'from sync');

  const localOnly = setup(undefined, { areas: { local: { prompt: 'from local' } } });
  assert.equal(await localOnly.storage.getPrompt(), 'from local');

  const syncBlank = setup(undefined, { areas: { sync: { prompt: '  ' }, local: { prompt: 'from local' } } });
  assert.equal(await syncBlank.storage.getPrompt(), 'from local');
});

test('a rejected/failing storage call still returns the default instead of throwing', async () => {
  const page = createPage({ url: 'https://chatgpt.com/' });
  page.window.chrome = {
    storage: {
      sync: { get: () => { throw new Error('storage exploded'); } },
      local: { get: () => { throw new Error('storage exploded'); } },
    },
  };
  loadModules(page, ['src/config.js', 'src/storage.js']);
  assert.equal(await page.window.chatProvokerStorage.getPrompt(), DEFAULT);
});

test('outside an extension (no chrome.storage) the default is used', async () => {
  const page = createPage({ url: 'https://chatgpt.com/' });
  loadModules(page, ['src/config.js', 'src/storage.js']);
  assert.equal(await page.window.chatProvokerStorage.getPrompt(), DEFAULT);
  assert.equal(page.window.chatProvokerStorage.onPromptChanged(() => {}), false);
});

/** Loads config + storage with a writable fake chrome.storage. */
function writable(initial = {}, options = {}) {
  const page = createPage({ url: 'chrome-extension://abc/src/options.html' });
  const fake = installChromeStorage(page, { initial, ...options });
  loadModules(page, ['src/config.js', 'src/storage.js']);
  return {
    ...page,
    storage: page.window.chatProvokerStorage,
    areas: fake.areas,
    listeners: fake.listeners,
  };
}

test('a saved prompt is written to sync and then read back verbatim', async () => {
  const { storage, areas } = writable();
  const result = await storage.savePrompt('My prompt version');
  assert.deepEqual({ ...result }, { ok: true, savedIn: 'sync' });
  assert.equal(areas.sync.prompt, 'My prompt version');
  assert.equal(await storage.getPrompt(), 'My prompt version');

  const reloaded = writable({ sync: { prompt: 'My prompt version' } });
  assert.equal(await reloaded.storage.getPrompt(), 'My prompt version');
});

test('a sync failure falls back to local and reports where it landed', async () => {
  const { storage, areas } = writable({}, { failing: { sync: true } });
  const result = await storage.savePrompt('into local');
  assert.deepEqual({ ...result }, { ok: true, savedIn: 'local' });
  assert.equal(areas.local.prompt, 'into local');
  assert.equal(await storage.getPrompt(), 'into local');
});

test('a stale value in a refusing area never shadows the newly saved prompt', async () => {
  // sync still holds the old prompt but now rejects writes: the new one lands
  // in local, and reading must return the new one, not the stale sync value.
  const { storage, areas } = writable(
    { sync: { prompt: 'the old one' } },
    { failing: { sync: { set: true } } }
  );
  const result = await storage.savePrompt('the new one');
  assert.deepEqual({ ...result }, { ok: true, savedIn: 'local' });
  assert.equal(areas.local.prompt, 'the new one');
  assert.equal(areas.sync.prompt, undefined, 'the stale sync value was removed');
  assert.equal(await storage.getPrompt(), 'the new one');
});

test('saving fails loudly when every area refuses, and stores nothing', async () => {
  const { storage, areas } = writable({}, { failing: { sync: true, local: true } });
  const result = await storage.savePrompt('nowhere to go');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'quota exceeded');
  assert.equal(areas.sync.prompt, undefined);
  assert.equal(areas.local.prompt, undefined);
  assert.equal(await storage.getPrompt(), DEFAULT);
});

test('saving a blank prompt clears the override instead of storing whitespace', async () => {
  const { storage, areas } = writable({ sync: { prompt: 'the old one' } });
  const result = await storage.savePrompt('   ');
  assert.deepEqual({ ...result }, { ok: true, empty: true });
  assert.equal(areas.sync.prompt, undefined);
  assert.equal(await storage.getPrompt(), DEFAULT);
});

test('an over-long prompt is refused before it reaches storage', async () => {
  const { storage, areas } = writable();
  const result = await storage.savePrompt('x'.repeat(5000));
  assert.deepEqual({ ...result }, { ok: false, reason: 'too-long' });
  assert.equal(areas.sync.prompt, undefined);
});

test('clearPrompt removes the key from every area so the default applies again', async () => {
  const { storage, areas } = writable({ sync: { prompt: 'sync' }, local: { prompt: 'local' } });
  const result = await storage.clearPrompt();
  assert.deepEqual({ ...result }, { ok: true, empty: true });
  assert.equal(areas.sync.prompt, undefined);
  assert.equal(areas.local.prompt, undefined);
  assert.equal(await storage.getPrompt(), DEFAULT);
});

test('save and clear without chrome.storage report a reason instead of throwing', async () => {
  const page = createPage({ url: 'chrome-extension://abc/src/options.html' });
  loadModules(page, ['src/config.js', 'src/storage.js']);
  const storage = page.window.chatProvokerStorage;
  assert.deepEqual({ ...(await storage.savePrompt('x')) }, { ok: false, reason: 'no-storage' });
  assert.deepEqual({ ...(await storage.clearPrompt()) }, { ok: false, reason: 'no-storage' });
});

test('onPromptChanged forwards a new prompt and refuses to send the default for unrelated keys', () => {
  const { storage, listeners } = setup('the old prompt');
  const seen = [];
  assert.equal(storage.onPromptChanged((value) => seen.push(value)), true);
  assert.equal(listeners.length, 1);

  listeners[0]({ prompt: { newValue: 'the new prompt' } });
  listeners[0]({ prompt: { newValue: '   ' } });
  listeners[0]({ someOtherSetting: { newValue: 'x' } });

  assert.deepEqual(seen, ['the new prompt', DEFAULT], 'blank falls back to the default, other keys ignored');
});
