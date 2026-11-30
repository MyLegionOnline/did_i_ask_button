// Scratch verification script — run the demo page in a real browser and check
// that the widget renders the artwork in the top-right corner and that one
// click inserts + sends the prompt.
const { chromium } = require('playwright-core');

const BASE = process.env.BASE || 'http://127.0.0.1:8138';
const OUT = process.env.OUT || '/tmp/legion/verify';

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(`${BASE}/demo/button-preview.html`, { waitUntil: 'load' });

  const widget = await page.evaluate(() => {
    const img = document.querySelector('#chat-provoker-button img');
    const root = document.getElementById('chat-provoker-root');
    const box = root.getBoundingClientRect();
    const cs = getComputedStyle(root);
    return {
      exists: Boolean(root),
      position: cs.position,
      top: cs.top,
      right: cs.right,
      zIndex: cs.zIndex,
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      renderedWidth: Math.round(img.getBoundingClientRect().width),
      renderedHeight: Math.round(img.getBoundingClientRect().height),
      boxTop: Math.round(box.top),
      boxRight: Math.round(window.innerWidth - box.right),
      viewportWidth: window.innerWidth,
      overflowsRight: box.right > window.innerWidth,
    };
  });
  console.log('WIDGET', JSON.stringify(widget, null, 2));

  await page.screenshot({ path: `${OUT}-before.png` });

  // One click: insert + send, no manual Send press.
  await page.click('#chat-provoker-button');
  await page.waitForTimeout(400);

  const after = await page.evaluate(() => ({
    messages: [...document.querySelectorAll('#log .msg')].map((n) => n.textContent),
    composerValue: document.getElementById('composer').value,
    openWindows: window.__opened || 0,
  }));
  console.log('AFTER_CLICK', JSON.stringify(after, null, 2));

  await page.screenshot({ path: `${OUT}-after.png` });
  await browser.close();

  const ok =
    widget.exists &&
    widget.position === 'fixed' &&
    widget.naturalWidth === 2372 &&
    widget.naturalHeight === 772 &&
    widget.overflowsRight === false &&
    after.messages.length === 1 &&
    after.messages[0] === 'Разве я просил тебя об этом где-то?';
  console.log(ok ? 'VISUAL_CHECK: PASS' : 'VISUAL_CHECK: FAIL');
  process.exit(ok ? 0 : 1);
})();
