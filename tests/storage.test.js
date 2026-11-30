'use strict';
/**
 * Storage layer: default prompt, stored prompt, and the fallback chain.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { createPage, loadModules } = require('./helpers/dom');

const DEFAULT = 'Разве я просил тебя об этом где-то?';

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
