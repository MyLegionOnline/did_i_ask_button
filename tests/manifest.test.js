'use strict';
/**
 * Ground truth for the shipped artefacts: manifest wiring, the 8 platforms,
 * the converted artwork and the toolbar icons.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { ROOT, createPage } = require('./helpers/dom');

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

/** Reads width/height/bit-depth/colour-type straight from the PNG header. */
function pngHeader(file) {
  const buf = fs.readFileSync(file);
  assert.equal(buf.readUInt32BE(0), 0x89504e47, 'PNG signature');
  assert.equal(buf.readUInt32BE(4), 0x0d0a1a0a, 'PNG signature');
  assert.equal(buf.slice(12, 16).toString('ascii'), 'IHDR', 'first chunk is IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25], // 6 === truecolour with alpha
    bytes: buf.length,
  };
}

const EXPECTED_HOSTS = [
  'chat.openai.com',
  'chatgpt.com',
  'claude.ai',
  'gemini.google.com',
  'perplexity.ai',
  'chat.deepseek.com',
  'chat.qwen.ai',
  'tongyi.aliyun.com',
  'kimi.com',
  'kimi.moonshot.cn',
  'chat.z.ai',
];

test('manifest is a valid MV3 manifest for a content-script-only extension', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(typeof manifest.name, 'string');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  // The joke button must never open anything: no popup, no background page.
  assert.equal(manifest.action.default_popup, undefined);
  assert.equal(manifest.background, undefined);
  assert.deepEqual(manifest.permissions, ['storage']);
});

test('the manifest loads in Chrome: no key that would make chrome://extensions reject it', () => {
  // default_locale without a matching _locales folder is a hard load error.
  if (manifest.default_locale !== undefined) {
    assert.ok(
      fs.existsSync(path.join(ROOT, '_locales', manifest.default_locale)),
      `_locales/${manifest.default_locale} must exist when default_locale is set`
    );
  }
  // JSON.parse succeeds only for strict JSON — no comments, no trailing commas.
  const raw = fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8');
  assert.equal(JSON.parse(raw).name, manifest.name, 'manifest.json parses as strict JSON');
});

test('the floating widget only shows on the supported sites, never on <all_urls>', () => {
  const matches = manifest.content_scripts[0].matches;
  assert.ok(!matches.includes('<all_urls>'));
  for (const entry of matches) {
    assert.match(entry, /^https:\/\/[a-z0-9.*-]+\/\*$/, `odd match pattern ${entry}`);
  }
  assert.equal(new Set(matches).size, matches.length, 'no duplicate match patterns');
});

test('every expected host has both a content_scripts match and a host permission', () => {
  const matches = manifest.content_scripts[0].matches.join(' ');
  const hostPermissions = manifest.host_permissions.join(' ');
  for (const host of EXPECTED_HOSTS) {
    assert.ok(matches.includes(`https://${host}/*`), `content_scripts match for ${host}`);
    assert.ok(hostPermissions.includes(host), `host_permissions for ${host}`);
  }
});

test('all files referenced by the manifest exist', () => {
  const files = [
    ...manifest.content_scripts[0].js,
    ...manifest.content_scripts[0].css,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    manifest.options_ui.page,
    'src/button/button.png',
  ];
  for (const file of files) {
    assert.ok(fs.existsSync(path.join(ROOT, file)), `missing ${file}`);
  }
});

test('the settings page is reachable from chrome://extensions and is not a popup', () => {
  assert.equal(manifest.options_ui.page, 'src/options.html');
  assert.equal(manifest.options_ui.open_in_tab, true);
  // Still not a popup and still no background worker (NG-001 / NG-002).
  assert.equal(manifest.action.default_popup, undefined);
  assert.equal(manifest.background, undefined);
});

test('button.png was converted 1:1 from the source artwork: same size, RGBA, alpha kept', () => {
  const header = pngHeader(path.join(ROOT, 'src/button/button.png'));
  // Pixel size of the supplied .tif — no resize allowed (R-005).
  assert.equal(header.width, 2372);
  assert.equal(header.height, 772);
  assert.equal(header.bitDepth, 8);
  assert.equal(header.colorType, 6, 'colour type 6 = 8-bit RGBA, alpha channel present');
  assert.ok(header.bytes > 1024, 'not an empty image');
});

test('toolbar icons are square PNGs at 16/48/128 and are RGBA', () => {
  for (const size of [16, 48, 128]) {
    const header = pngHeader(path.join(ROOT, `src/icons/icon${size}.png`));
    assert.equal(header.width, size, `icon${size} width`);
    assert.equal(header.height, size, `icon${size} height`);
    assert.equal(header.colorType, 6, `icon${size} keeps an alpha channel`);
  }
});

test('the built-in prompt is baked into the code as a usable non-empty string', () => {
  const config = fs.readFileSync(path.join(ROOT, 'src/config.js'), 'utf8');
  assert.ok(/DEFAULT_PROMPT\s*=\s*['"]/.test(config), 'DEFAULT_PROMPT is a string literal');
  const page = createPage({ url: 'chrome-extension://abc/src/options.html' });
  page.run('src/config.js');
  const prompt = page.window.chatProvokerConfig.DEFAULT_PROMPT;
  assert.equal(typeof prompt, 'string');
  assert.ok(prompt.trim().length > 0, 'the baked-in prompt is not empty');
  // The exact wording is owned by the prompt-default task; the options page and
  // the button only need something real to show and to send.
  assert.equal(prompt, prompt.trim(), 'no stray surrounding whitespace');
});

test('every string the user can see outside the chat page is English', () => {
  const CYRILLIC = /[\u0400-\u04FF]/;
  for (const file of ['manifest.json', 'src/options.html', 'src/options.js']) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const hit = text.match(CYRILLIC);
    assert.equal(hit, null, `${file} must not contain Cyrillic, found ${JSON.stringify(hit)}`);
  }
  // The three strings Chrome shows for the extension, plus the page language.
  for (const field of ['name', 'description']) {
    assert.match(manifest[field], /^[\x20-\x7E]+$/, `manifest.${field} is English`);
  }
  assert.match(manifest.action.default_title, /^[\x20-\x7E]+$/, 'the tooltip is English');
  assert.match(
    fs.readFileSync(path.join(ROOT, 'src/options.html'), 'utf8'),
    /<html lang="en">/,
    'the options page declares English'
  );
});

test('no rocketprompt code was copied: no vendor files, no popup/modal, minimal layout', () => {
  const own = fs.readdirSync(ROOT);
  for (const forbidden of ['popup.html', 'popup.js', 'popup.css', 'background.js', 'content.bundle.js']) {
    assert.ok(!own.includes(forbidden), `${forbidden} must not exist`);
  }
  // What the repository actually ships: top-level entries that git does not
  // ignore. Working material that stays on disk but is ignored (docs/, project/,
  // .local/, .legion/, node_modules/) is not part of the shipped repository.
  const shipped = own.filter((entry) => {
    try {
      execFileSync('git', ['check-ignore', '-q', '--', entry], { cwd: ROOT, stdio: 'ignore' });
      return false;
    } catch {
      return true;
    }
  });
  const allowedTopLevel = new Set([
    'manifest.json', 'README.md', 'package.json', 'package-lock.json', '.gitignore',
    'src', 'tools', 'tests', 'demo', 'node_modules', '.git', '.legion',
    // Generated tool output (probes, rendered placement proof) — ignored, never shipped.
    '.local',
  ]);
  for (const entry of shipped) {
    assert.ok(allowedTopLevel.has(entry), `unexpected top-level entry ${entry}`);
  }
  // Any rocketprompt-only machinery would have to show up in the content script.
  const content = ['src/content.js', 'src/chat-editor.js', 'src/button.js']
    .map((file) => fs.readFileSync(path.join(ROOT, file), 'utf8'))
    .join('\n');
  for (const forbidden of ['toggleModal', 'prompt-main-search', 'contextMenus', 'clipboardWrite']) {
    assert.ok(!content.includes(forbidden), `${forbidden} must not appear in the extension code`);
  }
});

test('working material stays out of the repository: docs/ and project/ are untracked and ignored', () => {
  // The evidence directories are working material of the room: they may exist
  // on disk (nothing is deleted) but must never be tracked, so an outside user
  // who loads the unpacked extension never receives them.
  const tracked = execFileSync('git', ['ls-files', 'docs', 'project'], {
    cwd: ROOT, encoding: 'utf8',
  }).trim();
  assert.equal(tracked, '', `docs/ and project/ must not be tracked, got:\n${tracked}`);

  // .gitignore is what keeps them out, and .local/ is the redirected output dir.
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  for (const rule of ['docs/', 'project/', '.local/']) {
    assert.ok(
      ignore.split('\n').some((line) => line.trim() === rule),
      `.gitignore must contain a ${rule} rule`
    );
  }

  // git agrees: whatever exists there is ignored, never reported as a change.
  const status = execFileSync('git', ['status', '--short', '--', 'docs', 'project'], {
    cwd: ROOT, encoding: 'utf8',
  }).trim();
  for (const line of status.split('\n').filter(Boolean)) {
    assert.ok(line.startsWith('!!'), `docs/ and project/ must show as ignored, got: ${line}`);
  }

  // And the ignore rules really apply to a path in those directories, whether
  // or not the directory happens to be materialised in this checkout.
  for (const path_ of ['docs/verification.md', 'project/screenshots/stand.png']) {
    assert.doesNotThrow(
      () => execFileSync('git', ['check-ignore', '-q', '--', path_], { cwd: ROOT, stdio: 'ignore' }),
      `${path_} must be git-ignored`
    );
  }
});
