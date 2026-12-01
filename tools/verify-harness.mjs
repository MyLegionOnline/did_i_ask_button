#!/usr/bin/env node
/**
 * Runs tests/harness.html headlessly (jsdom) and prints the stand's scenario
 * results.
 *
 * The stand itself is the deliverable; this script only drives it so the result
 * can be reproduced with one command:
 *
 *     node tools/verify-harness.mjs
 *
 * Exit code 0 = every scenario passed.
 *
 * What this can and cannot prove: jsdom has no layout engine and no image
 * decoder, so the stand reports 0x0 boxes and naturalWidth 0 here. The pixel
 * size, the alpha channel and the top-right position are therefore checked in a
 * real browser by a person and against the PNG header.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HARNESS = path.join(ROOT, 'tests', 'harness.html');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

/**
 * The baked-in default, taken from the shipped src/config.js itself (the prompt
 * is now an array of lines joined with '\n', so a regex over the source no
 * longer reads it). Evaluating the file is also what the browser does.
 */
function readDefaultPrompt() {
  const source = fs.readFileSync(path.join(ROOT, 'src', 'config.js'), 'utf8');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'src/config.js' });
  return sandbox.chatProvokerConfig.DEFAULT_PROMPT;
}
const DEFAULT_PROMPT = readDefaultPrompt();

const results = [];
let failures = 0;

function record(scenario, expected, actual) {
  const ok = expected === actual;
  if (!ok) failures += 1;
  results.push({ scenario, expected, actual, ok });
  return ok;
}

function recordTrue(scenario, actual, expected = 'yes') {
  return record(scenario, expected, actual ? 'yes' : 'no');
}

/** Opens the stand with the given query string and waits for it to settle. */
async function openHarness(query = '') {
  const file = `file://${HARNESS}${query ? `?${query}` : ''}`;
  const dom = await JSDOM.fromFile(HARNESS, {
    url: file,
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  await new Promise((resolve) => {
    if (window.chatProvokerHarness) resolve();
    else window.addEventListener('load', resolve, { once: true });
  });
  if (!window.chatProvokerHarness) throw new Error(`the stand did not initialise: ${file}`);
  return dom;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/* -------------------------------------------------------------------------- *
 * 1. Default prompt with an empty store.
 * -------------------------------------------------------------------------- */
{
  const dom = await openHarness('platform=chatgpt');
  const { window } = dom;
  const h = window.chatProvokerHarness;
  await h.setStored('');
  await sleep(20);
  const effective = await h.effectivePrompt();
  record('stand / empty storage → effective prompt', DEFAULT_PROMPT, effective);
  const before = h.sentTexts().length;
  await h.click();
  recordTrue('stand / click inserted text into the composer', h.state.inserts > 0);
  record('stand / click sent exactly one message', before + 1, h.sentTexts().length);
  record('stand / the sent text is the baked-in default', DEFAULT_PROMPT, h.lastSent());
  record('stand / the extension reported a full insert+send', '{"ok":true,"inserted":true,"sent":true,"method":"send-button"}', JSON.stringify(h.lastResult().result));
  record('stand / the mock chat app received the submission from the Send button', 'click', h.state.method);
  dom.window.close();
}

/* -------------------------------------------------------------------------- *
 * 2. A prompt saved in the options page is the one that gets sent.
 * -------------------------------------------------------------------------- */
{
  const dom = await openHarness('platform=claude');
  const { window } = dom;
  const h = window.chatProvokerHarness;
  const custom = 'Ты уверен, что это моя идея?';
  const saved = await h.setStored(custom);
  record('stand / saving a custom prompt reports success', true, saved.ok === true);
  record('stand / saved prompt is read back from storage', custom, await h.effectivePrompt());
  await h.click();
  record('stand / the sent text is the saved prompt', custom, h.lastSent());
  dom.window.close();
}

/* -------------------------------------------------------------------------- *
 * 3. Clearing the store falls back to the default again.
 * -------------------------------------------------------------------------- */
{
  const dom = await openHarness('platform=gemini');
  const { window } = dom;
  const h = window.chatProvokerHarness;
  await h.setStored('временный промпт');
  const cleared = await window.chatProvokerStorage.clearPrompt();
  record('stand / clearing the store reports success', true, cleared.ok === true);
  record('stand / after clearing the default applies again', DEFAULT_PROMPT, await h.effectivePrompt());
  await h.click();
  record('stand / the message sent after clearing is the default', DEFAULT_PROMPT, h.lastSent());
  dom.window.close();
}

/* -------------------------------------------------------------------------- *
 * 4. The widget itself: mounted once, from the packaged PNG, fixed top-right.
 * -------------------------------------------------------------------------- */
{
  const dom = await openHarness('platform=chatgpt');
  const { window } = dom;
  const doc = window.document;
  const roots = doc.querySelectorAll('#chat-provoker-root');
  record('stand / exactly one widget is mounted', 1, roots.length);
  const image = doc.querySelector('#chat-provoker-button img');
  recordTrue('stand / the button is an <img>', Boolean(image));
  record(
    'stand / the artwork URL points at the packaged PNG',
    '../src/button/button.png',
    image && image.getAttribute('src')
  );

  const css = fs.readFileSync(path.join(ROOT, 'src', 'button.css'), 'utf8');
  const rootRule = /#chat-provoker-root\.chat-provoker\s*\{([^}]*)\}/.exec(css)[1];
  recordTrue('stand / CSS pins the widget with position: fixed', /position:\s*fixed/.test(rootRule));
  recordTrue('stand / CSS pins the widget to the top-right corner', /top:\s*12px/.test(rootRule) && /right:\s*12px/.test(rootRule));
  recordTrue('stand / CSS keeps the artwork at its intrinsic size', /width:\s*auto/.test(css) && /height:\s*auto/.test(css));
  recordTrue('stand / no popup and no background page in the manifest', MANIFEST.action.default_popup === undefined && MANIFEST.background === undefined);
  dom.window.close();
}

/* -------------------------------------------------------------------------- *
 * 5. Every supported platform has a working adapter on the stand.
 * -------------------------------------------------------------------------- */
const platformIds = MANIFEST.content_scripts[0].matches
  .map((pattern) => pattern.replace(/^https:\/\//, '').replace(/\/\*$/, ''))
  .filter((host, index, all) => all.indexOf(host) === index)
  .map((host) => {
    const known = {
      'chat.openai.com': 'chatgpt',
      'chatgpt.com': 'chatgpt',
      'claude.ai': 'claude',
      'gemini.google.com': 'gemini',
      'www.perplexity.ai': 'perplexity',
      'perplexity.ai': 'perplexity',
      'chat.deepseek.com': 'deepseek',
      'chat.qwen.ai': 'qwen',
      'tongyi.aliyun.com': 'qwen',
      'kimi.com': 'kimi',
      'www.kimi.com': 'kimi',
      'kimi.moonshot.cn': 'kimi',
      'chat.z.ai': 'zai',
    };
    return known[host];
  })
  .filter((id, index, all) => id && all.indexOf(id) === index);

for (const id of platformIds) {
  const dom = await openHarness(`platform=${id}`);
  const { window } = dom;
  const h = window.chatProvokerHarness;
  await h.setStored('');
  await h.click();
  record(`stand / ${id}: the click inserts text`, true, h.state.inserts > 0);
  record(`stand / ${id}: the extension submitted through the Send button`, 'send-button', h.lastResult().result.method);
  record(`stand / ${id}: the mock chat app received exactly one submission`, 1, h.state.sends);
  record(`stand / ${id}: the sent text is the prompt`, DEFAULT_PROMPT, h.lastSent());
  dom.window.close();
}

/* -------------------------------------------------------------------------- *
 * 6. R-004 host coverage: the real content script mounts on all eight domains.
 *    (The extension runs in Chrome; here each host URL is loaded into jsdom and
 *    src/content.js is executed exactly as manifest.json lists it.)
 * -------------------------------------------------------------------------- */
const { createPage, loadModules } = await import(pathToFileURL(path.join(ROOT, 'tests', 'helpers', 'dom.js')).href);
const hosts = [
  'chat.openai.com',
  'chatgpt.com',
  'claude.ai',
  'gemini.google.com',
  'www.perplexity.ai',
  'perplexity.ai',
  'chat.deepseek.com',
  'chat.qwen.ai',
  'tongyi.aliyun.com',
  'kimi.com',
  'www.kimi.com',
  'kimi.moonshot.cn',
  'chat.z.ai',
];
const mountByPlatform = new Map();
for (const host of hosts) {
  const page = createPage({ url: `https://${host}/`, html: '<div class="ProseMirror" contenteditable="true"></div><textarea></textarea><button aria-label="Send"></button>' });
  page.window.chrome = {
    runtime: { getURL: (p) => `chrome-extension://abc123/${p}` },
    storage: {
      sync: { get: (keys, cb) => cb({}) },
      local: { get: (keys, cb) => cb({}) },
      onChanged: { addListener: () => {} },
    },
  };
  loadModules(page);
  const mounted = Boolean(page.window.document.getElementById('chat-provoker-root'));
  const adapter = page.window.chatProvokerPlatforms.findPlatform(host);
  mountByPlatform.set(adapter ? adapter.id : host, mounted);
  record(`host coverage / ${host}: content script mounts the button`, true, mounted);
  page.dom.window.close();
}
record('host coverage / every adapter mounted on every domain', 'yes', [...mountByPlatform.values()].every(Boolean) ? 'yes' : 'no');

/* -------------------------------------------------------------------------- *
 * Report
 * -------------------------------------------------------------------------- */
const width = results.reduce((max, row) => Math.max(max, row.scenario.length), 20);
console.log(`${'SCENARIO'.padEnd(width)}  RESULT`);
console.log('-'.repeat(width + 8));
for (const row of results) {
  console.log(`${row.scenario.padEnd(width)}  ${row.ok ? 'PASS' : `FAIL (expected ${JSON.stringify(row.expected)}, got ${JSON.stringify(row.actual)})`}`);
}
console.log('-'.repeat(width + 8));
console.log(`${results.length - failures}/${results.length} scenarios passed`);
process.exit(failures === 0 ? 0 : 1);
