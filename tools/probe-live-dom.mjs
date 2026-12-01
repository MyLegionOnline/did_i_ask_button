#!/usr/bin/env node
/**
 * Runs the *shipped* content script against the HTML the real sites serve right
 * now, without an account.
 *
 * For every supported host it fetches the page as a browser would, loads the
 * response into jsdom with that host's URL, then executes the very files
 * manifest.json lists — src/content.js included — and asks:
 *
 *   - did the content script find an adapter for this host and mount the button?
 *   - did the platform's own input selector match something on the real page?
 *   - did the platform's own Send selector match something on the real page?
 *
 * This is the closest thing to "real platform" evidence available inside the
 * container: it uses the real DOM of the real sites, but it cannot log in, so it
 * says nothing about whether the button is *visible* or whether the site accepts
 * the submitted message. Those two questions are answered by a person with
 * Chrome and accounts; the written-up results are working material kept outside
 * the repository.
 *
 * Usage:  node tools/probe-live-dom.mjs [--json .local/live-dom-probe.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const SCRIPTS = MANIFEST.content_scripts[0].js;
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  'Chrome/131.0.0.0 Safari/537.36';

const jsonFlag = process.argv.indexOf('--json');
const jsonPath = jsonFlag !== -1 ? process.argv[jsonFlag + 1] : null;

const HOSTS = [
  'chat.openai.com',
  'chatgpt.com',
  'claude.ai',
  'gemini.google.com',
  'perplexity.ai',
  'www.perplexity.ai',
  'chat.deepseek.com',
  'chat.qwen.ai',
  'tongyi.aliyun.com',
  'kimi.com',
  'www.kimi.com',
  'kimi.moonshot.cn',
  'chat.z.ai',
];

function fetchHtml(url) {
  // curl rather than fetch(): Google sends more response headers than Node's
  // undici accepts ("Headers Overflow Error"), and curl is already present.
  try {
    const out = execFileSync(
      'curl',
      ['-sS', '-L', '--max-time', '30', '-A', UA,
       '-H', 'Accept: text/html,application/xhtml+xml', '-H', 'Accept-Language: en-US,en;q=0.9',
       '-w', '\n%{http_code}', url],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
    );
    const split = out.lastIndexOf('\n');
    const status = Number(out.slice(split + 1));
    const html = out.slice(0, split);
    return { status, html, error: status >= 400 ? `HTTP ${status}` : null };
  } catch (err) {
    return { status: null, html: '', error: `${err.name}: ${err.message}` };
  }
}

const rows = [];
for (const host of HOSTS) {
  const url = `https://${host}/`;
  const { status, html, error } = await fetchHtml(url);
  const row = { host, url, status, error, html_bytes: html.length, adapter: null, mounted: false, input: null, send: null };

  if (html) {
    const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
    const { window } = dom;
    // jsdom has no layout engine; give every element a box so the visibility
    // filter in src/chat-editor.js behaves as it does in a browser.
    window.Element.prototype.getBoundingClientRect = function () {
      return { x: 0, y: 0, top: 0, left: 0, right: 600, bottom: 60, width: 600, height: 60, toJSON() { return this; } };
    };
    window.Element.prototype.getClientRects = function () { return [this.getBoundingClientRect()]; };
    window.chrome = {
      runtime: { getURL: (p) => `chrome-extension://abc123/${p}` },
      storage: {
        sync: { get: (keys, cb) => cb({}) },
        local: { get: (keys, cb) => cb({}) },
        onChanged: { addListener: () => {} },
      },
    };
    try {
      for (const file of SCRIPTS) {
        window.eval(fs.readFileSync(path.join(ROOT, file), 'utf8'));
      }
      const adapter = window.chatProvokerPlatforms.findPlatform(host);
      row.adapter = adapter ? adapter.id : null;
      row.mounted = Boolean(window.document.getElementById('chat-provoker-root'));
      if (adapter) {
        const input = window.chatProvokerEditor.findInputElement(window.document, adapter);
        const send = window.chatProvokerEditor.findSendButton(window.document, adapter);
        row.input = input ? describe(input) : null;
        row.send = send ? describe(send) : null;
        // Which selector actually matched: the adapter's own, or the generic fallback?
        row.input_selector_hits = adapter.input.filter((sel) => { try { return window.document.querySelector(sel); } catch { return false; } });
        row.send_selector_hits = adapter.send.filter((sel) => { try { return window.document.querySelector(sel); } catch { return false; } });
        row.matched_by = {
          input: row.input_selector_hits.length ? 'platform-selector' : (input ? 'generic-fallback' : 'none'),
          send: row.send_selector_hits.length ? 'platform-selector' : (send ? 'generic-fallback' : 'none'),
        };
      }
    } catch (err) {
      row.error = `${row.error ? row.error + ' · ' : ''}jsdom: ${err.message}`;
    }
    dom.window.close();
  }

  rows.push(row);
  console.log(
    `${host.padEnd(22)} HTTP ${String(status ?? 'ERR').padEnd(4)} html=${String(html.length).padStart(7)}B ` +
    `adapter=${String(row.adapter).padEnd(11)} mounted=${row.mounted ? 'yes' : 'no '} ` +
    `input=${row.input ? 'found' : 'none '} send=${row.send ? 'found' : 'none '}` +
    (row.error ? `  [${row.error}]` : '')
  );
  if (row.input) console.log(`${''.padEnd(22)} └─ input: ${row.input}  (${row.matched_by.input})`);
  if (row.send) console.log(`${''.padEnd(22)} └─ send:  ${row.send}  (${row.matched_by.send})`);
}

function describe(el) {
  const id = el.id ? `#${el.id}` : '';
  const cls = el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
  const aria = el.getAttribute('aria-label') ? `[aria-label="${el.getAttribute('aria-label')}"]` : '';
  const test = el.getAttribute('data-testid') ? `[data-testid="${el.getAttribute('data-testid')}"]` : '';
  return `${el.tagName.toLowerCase()}${id}${cls}${aria}${test}`.slice(0, 120);
}

if (jsonPath) {
  fs.mkdirSync(path.dirname(path.resolve(jsonPath)), { recursive: true });
  fs.writeFileSync(jsonPath, JSON.stringify(rows, null, 2) + '\n', 'utf8');
  console.log(`\nraw results → ${jsonPath}`);
}
