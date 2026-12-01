'use strict';
/**
 * Storage layer: default prompt, stored prompt, and the fallback chain.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { createPage, loadModules } = require('./helpers/dom');
const { installChromeStorage } = require('./helpers/storage-fake');

// The English default baked into src/config.js (R-002). Written line by line so
// any stray edit to the source shows up here as a mismatch.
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
  const { storage } = setup('Мой собственный промпт');
  assert.equal(await storage.getPrompt(), 'Мой собственный промпт');
});

test('blank and non-string stored values fall back to the default', async () => {
  for (const stored of ['', '   ', '\n\t ', null, 42, {}, []]) {
    const { storage } = setup(stored);
    assert.equal(await storage.getPrompt(), DEFAULT, `stored=${JSON.stringify(stored)}`);
  }
});

test('a saved prompt that keeps leading/trailing spaces is not trimmed', async () => {
  const { storage } = setup('  промпт с отступами  ');
  assert.equal(await storage.getPrompt(), '  промпт с отступами  ');
});

test('sync is preferred, local is used when sync is empty', async () => {
  const syncFirst = setup(undefined, { areas: { sync: { prompt: 'из sync' }, local: { prompt: 'из local' } } });
  assert.equal(await syncFirst.storage.getPrompt(), 'из sync');

  const localOnly = setup(undefined, { areas: { local: { prompt: 'из local' } } });
  assert.equal(await localOnly.storage.getPrompt(), 'из local');

  const syncBlank = setup(undefined, { areas: { sync: { prompt: '  ' }, local: { prompt: 'из local' } } });
  assert.equal(await syncBlank.storage.getPrompt(), 'из local');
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
  const result = await storage.savePrompt('Моя версия промпта');
  assert.deepEqual({ ...result }, { ok: true, savedIn: 'sync' });
  assert.equal(areas.sync.prompt, 'Моя версия промпта');
  assert.equal(await storage.getPrompt(), 'Моя версия промпта');

  const reloaded = writable({ sync: { prompt: 'Моя версия промпта' } });
  assert.equal(await reloaded.storage.getPrompt(), 'Моя версия промпта');
});

test('a sync failure falls back to local and reports where it landed', async () => {
  const { storage, areas } = writable({}, { failing: { sync: true } });
  const result = await storage.savePrompt('в local');
  assert.deepEqual({ ...result }, { ok: true, savedIn: 'local' });
  assert.equal(areas.local.prompt, 'в local');
  assert.equal(await storage.getPrompt(), 'в local');
});

test('a stale value in a refusing area never shadows the newly saved prompt', async () => {
  // sync still holds the old prompt but now rejects writes: the new one lands
  // in local, and reading must return the new one, not the stale sync value.
  const { storage, areas } = writable(
    { sync: { prompt: 'старый' } },
    { failing: { sync: { set: true } } }
  );
  const result = await storage.savePrompt('новый');
  assert.deepEqual({ ...result }, { ok: true, savedIn: 'local' });
  assert.equal(areas.local.prompt, 'новый');
  assert.equal(areas.sync.prompt, undefined, 'the stale sync value was removed');
  assert.equal(await storage.getPrompt(), 'новый');
});

test('saving fails loudly when every area refuses, and stores nothing', async () => {
  const { storage, areas } = writable({}, { failing: { sync: true, local: true } });
  const result = await storage.savePrompt('никуда');
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'quota exceeded');
  assert.equal(areas.sync.prompt, undefined);
  assert.equal(areas.local.prompt, undefined);
  assert.equal(await storage.getPrompt(), DEFAULT);
});

test('saving a blank prompt clears the override instead of storing whitespace', async () => {
  const { storage, areas } = writable({ sync: { prompt: 'старый' } });
  const result = await storage.savePrompt('   ');
  assert.deepEqual({ ...result }, { ok: true, empty: true });
  assert.equal(areas.sync.prompt, undefined);
  assert.equal(await storage.getPrompt(), DEFAULT);
});

test('an over-long prompt is refused before it reaches storage', async () => {
  const { storage, areas } = writable();
  const result = await storage.savePrompt('я'.repeat(5000));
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
  const { storage, listeners } = setup('старый промпт');
  const seen = [];
  assert.equal(storage.onPromptChanged((value) => seen.push(value)), true);
  assert.equal(listeners.length, 1);

  listeners[0]({ prompt: { newValue: 'новый промпт' } });
  listeners[0]({ prompt: { newValue: '   ' } });
  listeners[0]({ someOtherSetting: { newValue: 'x' } });

  assert.deepEqual(seen, ['новый промпт', DEFAULT], 'blank falls back to the default, other keys ignored');
});
