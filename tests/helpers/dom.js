'use strict';
/**
 * Loads the content-script modules into a jsdom window, exactly the way
 * manifest.json lists them, so the tests exercise the shipped files rather
 * than a paraphrase of them.
 */
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..', '..');

/** The js scripts of the single content_scripts entry, in order. */
function contentScriptFiles() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  return manifest.content_scripts[0].js;
}

/**
 * @param {object} [options]
 * @param {string} [options.url]   page URL (hostname decides the adapter)
 * @param {string} [options.html]  initial body markup
 * @returns {{dom: JSDOM, window: object, run: (name: string) => void}}
 */
function createPage(options = {}) {
  const url = options.url || 'https://chatgpt.com/';
  const dom = new JSDOM(
    `<!doctype html><html><body>${options.html || ''}</body></html>`,
    { url, runScripts: 'outside-only', pretendToBeVisual: true }
  );
  const { window } = dom;

  // jsdom has no layout engine; give every element a real box so the
  // visibility filter in chat-editor.js behaves like it does in a browser.
  window.Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
    const width = Number(this.getAttribute('data-test-width') || 600);
    const height = Number(this.getAttribute('data-test-height') || 60);
    return {
      x: 0, y: 0, top: 0, left: 0, right: width, bottom: height,
      width, height, toJSON() { return this; },
    };
  };
  window.Element.prototype.getClientRects = function getClientRects() {
    const rect = this.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? [rect] : [];
  };

  const files = contentScriptFiles();
  function run(file) {
    const source = fs.readFileSync(path.join(ROOT, file), 'utf8');
    vm.runInContext(source, dom.getInternalVMContext(), { filename: file });
  }

  return { dom, window, run, files };
}

/** Loads every module, optionally only some of them. */
function loadModules(page, names) {
  const wanted = names || page.files;
  wanted.forEach((file) => page.run(file));
  return page.window;
}

/** The js scripts the options page loads, in document order. */
function optionsPageFiles() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const page = manifest.options_ui.page;
  const markup = fs.readFileSync(path.join(ROOT, page), 'utf8');
  const scripts = [];
  const re = /<script[^>]+src="([^"]+)"/g;
  let match = re.exec(markup);
  while (match) {
    scripts.push(path.posix.join(path.posix.dirname(page), match[1]));
    match = re.exec(markup);
  }
  return scripts;
}

module.exports = { ROOT, createPage, loadModules, contentScriptFiles, optionsPageFiles };
