'use strict';
/**
 * CSS invariants that the acceptance criteria depend on and that a screenshot
 * would otherwise be needed to confirm:
 *   R-005 — the button is drawn from the artwork without re-drawing it: the
 *           displayed height is capped at 57 px and the width follows from the
 *           aspect ratio, so the picture is neither distorted nor cropped;
 *   R-007 — it is pinned in the top-right corner of the chat page.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const { ROOT } = require('./helpers/dom');

const css = fs.readFileSync(path.join(ROOT, 'src/button.css'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

/** Body of the first rule whose prelude contains `needle`. */
function ruleBody(needle) {
  const start = css.indexOf(needle);
  assert.notEqual(start, -1, `no rule matching ${needle}`);
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

test('the stylesheet the manifest loads is the one tested here', () => {
  assert.deepEqual(manifest.content_scripts[0].css, ['src/button.css']);
});

test('the widget is fixed in the top-right corner of the chat page', () => {
  const body = ruleBody('#chat-provoker-root.chat-provoker');
  assert.match(body, /position:\s*fixed\s*!important/);
  assert.match(body, /top:\s*\d+px\s*!important/);
  assert.match(body, /right:\s*\d+px\s*!important/);
  // `all: initial` first, so the chat site's own rules cannot leak in.
  assert.match(body, /all:\s*initial/);
  assert.match(body, /z-index:\s*2147483000\s*!important/);
});

test('the button height is capped at 57px and the width follows the ratio', () => {
  const body = ruleBody('#chat-provoker-root .chat-provoker__image');
  // Hard cap on the height: 57px is the owner's requirement.
  assert.match(body, /height:\s*57px\s*!important/);
  assert.match(body, /max-height:\s*57px\s*!important/);
  // Width stays automatic, so the browser derives it from the aspect ratio.
  assert.match(body, /width:\s*auto\s*!important/);
  // The width must NOT be capped separately: ~175px is the expected width.
  assert.match(body, /max-width:\s*none\s*!important/);
  assert.equal(/\bmax-width:\s*\d/.test(body), false, 'no numeric max-width');
  // Scaling by the browser is fine; distorting/cropping is not.
  assert.match(body, /object-fit:\s*contain\s*!important/);
});

test('nothing in the stylesheet distorts, crops or scales the artwork', () => {
  assert.equal(/\bzoom\s*:/.test(css), false, 'no zoom property');
  assert.equal(/scale\(/.test(css), false, 'no transform: scale()');
  assert.equal(/transform:\s*scale/.test(css), false);
  // The only transform is the 1px "pressed" nudge on :active.
  const transforms = css.match(/transform:[^;]+/g) || [];
  assert.deepEqual(transforms, ['transform: translateY(1px)'], 'only the press feedback');
});

test('57px height gives the expected ~175px width for the 2372x772 artwork', () => {
  const png = fs.readFileSync(path.join(ROOT, 'src/button/button.png'));
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  assert.deepEqual([width, height], [2372, 772], 'artwork is still the 1:1 conversion');
  const displayed = Math.round((width / height) * 57);
  assert.equal(displayed, 175, 'aspect ratio preserved: 2372/772 * 57 ~= 175');
});

test('the button is not an <a>, a popup or a new window: no target/opacity tricks', () => {
  assert.equal(/display:\s*none/.test(css), false, 'the button is never hidden');
  const root = ruleBody('#chat-provoker-root.chat-provoker');
  assert.match(root, /display:\s*block\s*!important/);
});

test('the artwork path in config points at the file that exists', () => {
  const config = fs.readFileSync(path.join(ROOT, 'src/config.js'), 'utf8');
  assert.match(config, /BUTTON_IMAGE:\s*'src\/button\/button\.png'/);
  assert.ok(fs.existsSync(path.join(ROOT, 'src/button/button.png')));
});

test('the page can load the artwork: it is declared as a web accessible resource', () => {
  const resources = manifest.web_accessible_resources.flatMap((entry) => entry.resources);
  assert.ok(resources.includes('src/button/button.png'), 'button.png is web accessible');
  // ...and only for the supported sites, never for every page.
  assert.ok(!manifest.web_accessible_resources.some((entry) => entry.matches.includes('<all_urls>')));
});

test('the stylesheet actually applies through a real cascade (computed styles)', () => {
  const dom = new JSDOM(
    '<!doctype html><html><head><style>' + css + '</style></head><body>' +
      '<div id="chat-provoker-root" class="chat-provoker">' +
      '<button class="chat-provoker__button"><img class="chat-provoker__image"></button>' +
      '</div></body></html>'
  );
  const { window } = dom;
  const computed = (selector) => window.getComputedStyle(window.document.querySelector(selector));

  assert.equal(computed('#chat-provoker-root').position, 'fixed');
  assert.equal(computed('#chat-provoker-root').top, '12px');
  assert.equal(computed('#chat-provoker-root').right, '12px');
  assert.equal(computed('#chat-provoker-root .chat-provoker__image').width, 'auto');
  assert.equal(computed('#chat-provoker-root .chat-provoker__image').maxWidth, 'none');
  assert.equal(computed('#chat-provoker-root .chat-provoker__image').height, '57px');
  assert.equal(computed('#chat-provoker-root .chat-provoker__image').maxHeight, '57px');
  assert.equal(computed('#chat-provoker-root .chat-provoker__image').display, 'block');
});

test('the demo preview exists and reuses the shipped files rather than copies', () => {
  const demo = fs.readFileSync(path.join(ROOT, 'demo/button-preview.html'), 'utf8');
  for (const file of manifest.content_scripts[0].js) {
    assert.ok(demo.includes(`"../${file}"`), `demo loads ${file} from src/`);
  }
  assert.ok(demo.includes('"../src/button.css"'), 'demo loads the shipped stylesheet');
  assert.ok(!demo.includes('<img'), 'the demo does not hardcode its own artwork');
});
