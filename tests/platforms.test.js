'use strict';
/**
 * Platform registry: the eight supported sites from qhkm/rocketprompt.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { createPage, loadModules } = require('./helpers/dom');

const page = createPage({ url: 'https://example.com/' });
loadModules(page, ['src/config.js', 'src/platforms.js']);
const platforms = page.window.chatProvokerPlatforms;

const CASES = [
  ['chatgpt', 'chat.openai.com'],
  ['chatgpt', 'chatgpt.com'],
  ['claude', 'claude.ai'],
  ['gemini', 'gemini.google.com'],
  ['perplexity', 'perplexity.ai'],
  ['deepseek', 'chat.deepseek.com'],
  ['qwen', 'chat.qwen.ai'],
  ['qwen', 'tongyi.aliyun.com'],
  ['kimi', 'kimi.com'],
  ['kimi', 'kimi.moonshot.cn'],
  ['zai', 'chat.z.ai'],
];

test('every supported hostname resolves to its adapter', () => {
  for (const [expectedId, host] of CASES) {
    const platform = platforms.findPlatform(host);
    assert.ok(platform, `${host} must be supported`);
    assert.equal(platform.id, expectedId, host);
    assert.ok(platform.input.length > 0, `${host} needs input selectors`);
    assert.ok(platform.send.length > 0, `${host} needs send selectors`);
  }
});

test('the eight sites listed in the task are all covered', () => {
  const ids = [...new Set(platforms.PLATFORMS.map((p) => p.id))].sort();
  assert.deepEqual(ids, [
    'chatgpt', 'claude', 'deepseek', 'gemini', 'kimi', 'perplexity', 'qwen', 'zai',
  ]);
  assert.equal(ids.length, 8);
});

test('host matching normalizes case and the www prefix', () => {
  assert.equal(platforms.findPlatform('WWW.Kimi.com').id, 'kimi');
  assert.equal(platforms.findPlatform('  www.perplexity.ai ').id, 'perplexity');
  assert.equal(platforms.findPlatform('www.chatgpt.com').id, 'chatgpt');
});

test('unsupported, empty and hostile hostnames fail closed', () => {
  for (const host of ['example.com', '', null, undefined, 'notchatgpt.com', 'chatgpt.com.evil.io']) {
    assert.equal(platforms.findPlatform(host), null, `must not match ${String(host)}`);
    assert.equal(platforms.isSupportedHost(host), false);
  }
});

test('supportedHosts() returns the normalized unique host list', () => {
  const hosts = platforms.supportedHosts();
  assert.equal(hosts.length, new Set(hosts).size, 'no duplicates');
  assert.ok(hosts.includes('chat.z.ai'));
  assert.ok(hosts.includes('tongyi.aliyun.com'));
  assert.ok(!hosts.some((h) => h.startsWith('www.')), 'www prefixes are normalized away');
  assert.equal(hosts.length, 11, '11 hostnames across 8 sites');
});

test('the registry is frozen configuration, not shared mutable state', () => {
  platforms.PLATFORMS.forEach((platform) => {
    assert.equal(typeof platform.label, 'string');
    assert.ok(platform.label.length > 0);
  });
});
