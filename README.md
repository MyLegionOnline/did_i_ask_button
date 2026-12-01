# Did I Ask? — Chrome extension

A joke extension for Chrome (Manifest V3): on the pages of the supported AI chats a
floating picture button appears in the top-right corner. A single click on it
inserts a prepared prompt into the input box and sends it to the chat right away.

* No popups, modals or extra windows for the action itself: a click on the button
  inserts the prompt and sends it directly on the chat page (only the options page
  opens in a separate tab).
* The button is drawn from the supplied picture as-is and is displayed with its
  aspect ratio kept, capped at a height of 57 px (see "Button artwork").
* The extension is written from scratch. It is **not** a fork of `rocketprompt`:
  only the list of supported platforms and the idea of input-field adapter lookup
  were taken from there.

---

## Install (Load unpacked)

1. Download/clone this repository to disk.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (the "Developer mode" switch in the top-right corner
   of the extensions page).
4. Click **Load unpacked**.
5. Select the **repository root folder** — the one that contains `manifest.json`
   (important: the root itself, not `src/`).
6. "Did I Ask?" appears in the list. Make sure it is enabled.
7. Open any of the supported platforms (see below) — the button appears in the
   top-right corner of the chat page immediately.

To update after a code change: on `chrome://extensions` click the reload button
(⟳) on the extension card, then reload the chat page (F5).

No publishing to the Chrome Web Store is required — the extension is installed
by hand.

## Supported platforms

The platforms are the same as in [qhkm/rocketprompt](https://github.com/qhkm/rocketprompt) —
8 services / 11 hosts:

| # | Platform | Hosts |
|---|---|---|
| 1 | ChatGPT | `chat.openai.com`, `chatgpt.com` |
| 2 | Claude | `claude.ai` |
| 3 | Google Gemini | `gemini.google.com` |
| 4 | Perplexity | `perplexity.ai`, `www.perplexity.ai` |
| 5 | DeepSeek | `chat.deepseek.com` |
| 6 | Qwen / Tongyi | `chat.qwen.ai`, `tongyi.aliyun.com` |
| 7 | Kimi | `kimi.com`, `kimi.moonshot.cn` |
| 8 | Z.ai | `chat.z.ai` |

On any other page the extension does nothing at all (the content script is never
even started — the manifest has no `<all_urls>`).

## How a click works

1. The user's prompt is read from `chrome.storage`; if the storage is empty, the
   default baked into `src/config.js` is used.
2. The text is inserted into the page's input field (composer):
   * for `<textarea>` / `<input>` — through the native `value` setter from the
     prototype, so React/Vue `onChange` fires;
   * for rich editors (ProseMirror — ChatGPT/Claude) — with
     `document.execCommand('insertText')`, so the editor's internal state does not
     get out of sync;
   * for Lexical (Perplexity, Kimi) and Quill (Gemini) — HTML built from `<p>`
     paragraphs, because those editors format text line by line.
3. Either way, `input` (as an `InputEvent` with `inputType: 'insertText'`) and
   `change` events are dispatched.
4. After `SEND_DELAY_MS` (60 ms, so the UI has time to enable the Send button) the
   send button is clicked — using the platform's selectors, and if there is none,
   `Enter` is sent to the composer. No manual Send click is needed.

If a platform changes its selectors, the generic fallback works (`textarea`,
`[contenteditable]`, `button[type=submit]`, `button[aria-label*=Send]`), so the
button keeps working.

A repeated click within `CLICK_REARM_MS` (1200 ms) is ignored, so an accidental
double click cannot send the prompt twice.

## Configuring the prompt

The default prompt is baked into the code. The current built-in text is:

```
STOP. Your last response does not meet my expectations.
Do not guess what I meant, and do not generate new outputs based on assumptions.
Follow this algorithm strictly:
1. Briefly acknowledge that the current output is incorrect.
2. Ask me exactly 3 specific clarifying questions to determine:
a) My actual goal.
b) What exactly was flawed in your approach or previous response.
3. Stop and wait for my answers. Do not take any further action on the task or generate any new content until I reply.
Ask these questions right now.
```

The user can look at it and rewrite it: on `chrome://extensions`, on the extension
card click **Details → Extension options** (the page opens in a separate tab —
`options_ui.open_in_tab: true`). There the current text that the button will send
is shown, it can be edited and saved with **Save**; the **Restore default** button
clears the storage and the default applies again. After saving, the chat page does
not have to be reloaded: the next click on the button already uses the new version.

Storage (`src/storage.js`):

* the key is `prompt`; writes go to `chrome.storage.sync`, and if sync refuses
  (quota, synchronization switched off) — to `chrome.storage.local`;
* reads check `sync`, then `local`; if the value is missing, is not a string or
  contains only whitespace, the default from `src/config.js` is used;
* `savePrompt()` does not swallow errors: the options page shows the reason
  instead of a silent "saved". An empty field is not saved — it clears the
  override;
* text that is too long is rejected before writing: the readable limit is
  `PROMPT_MAX_LENGTH = 2000` characters and it is unchanged (Cyrillic in UTF-8
  takes 2 bytes per character, and `chrome.storage.sync` has a quota of 8 KB per
  item, so the limit keeps a write inside the quota);
* `onPromptChanged()` lets the content script pick up changes on the fly while
  the chat page is already open.

## Repository layout

```
manifest.json              MV3 manifest: matches, content_scripts, icons, web_accessible_resources
src/config.js              default prompt and constants
src/platforms.js           registry of the 8 platforms: hosts, composer and Send selectors, editor type
src/chat-editor.js         insert text + send (native setter, execCommand, HTML, Enter fallback)
src/button.js              floating button: mounting and click handler
src/button.css             button styles (fixed, top-right corner, height 57 px, width from the aspect ratio)
src/storage.js             reading and writing the prompt in chrome.storage (sync → local) with a default fallback
src/options.html           options page: view / rewrite / reset the prompt
src/options.js             options page logic (loading, saving, errors)
src/content.js             content script entry point: wires everything together
src/button/button.png      button picture: the source file, converted 1:1 to PNG
src/icons/icon16|48|128.png  extension icons (a technical Chrome requirement)
tools/convert-button.py    .tif → .png conversion script, 1:1 with a pixel check
tools/make-icons.py        script that derives the icons from the source picture
tools/render-placement.py  script that renders proof of the button placement on a page
tools/verify-harness.mjs   headless run of the stand: 65 insert+send scenarios
tools/probe-live-dom.mjs   runs the real content script on live platform pages
tools/probe-platforms.py   host reachability and composer markers in the static HTML
tests/                     unit tests (node:test + jsdom)
tests/harness.html         local stand: a mock chat (React-like input + Send)
demo/button-preview.html   static preview of the button's look and behaviour
```

Verification material (the platform and stand reports, stand screenshots, raw
probes, the button placement rendering) is working material of this room. It
lives on disk inside the room, but it is **not shipped in the repository**: those
directories are not tracked by git and are listed in `.gitignore`.

None of the rocketprompt code is in this repository: no `popup.html/js`, no
`background.js`, no prompt manager (folders, categories, search), no hotkeys, no
context menu. The only "sync" here is what was agreed in Q-004: the prompt itself
lives in `chrome.storage.sync` with a fallback to `chrome.storage.local` — not a
prompt manager from rocketprompt.

## Button artwork

The source is a ready-made image with transparency that the user forbade to
redraw. It lives outside the repository, in the room's input files, in the `.tif`
format that a browser cannot display. The file was therefore converted to PNG
**1:1** — that is a container change, not a redraw:

* source file: `2372 × 772`, RGBA (the alpha channel is present);
* `src/button/button.png`: `2372 × 772`, RGBA, 8 bits per channel, alpha kept;
* no resize, no crop, no colour change — the pixels are compared byte by byte by
  `tools/convert-button.py`, which fails if the data does not match.

The button is displayed with a height cap: in `src/button.css` the picture has
`height: 57px` (and `max-height: 57px`) with `width: auto`, so the browser derives
the width from the aspect ratio of the source — `2372 / 772 × 57 ≈ 175 px`. There
is neither `zoom` nor `transform: scale` nor a fixed width in the stylesheet: the
picture is not distorted and not cropped, and the `button.png` file itself is
never redrawn. The icons in `src/icons/` are a separate technical artifact that
Chrome requires; they are made from the same picture and do not affect the button.

Shown at 1:1 the `2372 × 772` banner would take roughly 185% of the width of a
1280 px viewport and run off the left edge, covering the chat, so the owner asked
for the proportions to be kept and the displayed height to be capped at 57 px.
If the whole picture ever has to fit on an ordinary screen, the owner's one-line
fix is `max-width: 320px` in `src/button.css`; that is a display-size change in
CSS only — the shipped asset stays the 1:1 PNG conversion of the original `.tif`
and resizing or cropping the file is forbidden by the earlier spec and has not
been done.

## Tests

```bash
npm install     # once: installs jsdom only (a devDependency)
npm test
```

73 tests on the built-in `node:test` with `jsdom` (7 files, `tests/*.test.js`).
They cover what can be checked without real accounts:

* the manifest: MV3, no `default_popup`/`background`, no `<all_urls>`, every file
  it lists exists, all 11 hosts are present both in `matches` and in
  `host_permissions`;
* the picture: PNG `2372 × 772`, RGBA, alpha kept; icons 16/48/128;
* the platform registry: all 8 services, case and `www` normalization, and
  "foreign" hosts (`example.com`, `chatgpt.com.evil.io`) do not match;
* insert and send for every editor strategy: textarea, ProseMirror, Lexical,
  Quill, plus the fallbacks to Enter and to changed selectors;
* HTML is escaped — a prompt cannot inject markup into the composer;
* storage: the default when the value is empty, `sync` taking priority over
  `local`, a saved prompt being used as-is, a storage error not breaking the
  button, a write going to `sync` with a fallback to `local`, both stores failing
  returning the reason, an empty value clearing the override, and an over-long
  text being rejected;
* the options page: it shows the default with an empty storage and the saved
  version with a non-empty one, it saves an edit, **Restore default** brings the
  default back, write errors are shown as text, and the page does not break
  without `chrome.storage`;
* the "options → button" link: the prompt saved on the page is exactly the text
  that a click on the button inserts and sends to the chat, and after the storage
  is cleared the default is sent again;
* the button itself: it mounts once, paints the packaged PNG, does nothing on
  unsupported pages, one click means one send, a double click does not send
  twice, and a click does not open anything;
* the repository contents: the verification working material stays on disk but git
  does not track it — `git ls-files` over the material directories is empty, those
  directories only show up as ignored, and the matching rules are pinned in
  `.gitignore`.

The stand and live-platform checks are run like this (raw results go to a
git-ignored scratch directory, and the report on them is room working material
that is not shipped in the repository):

```bash
npm run test:harness      # 65 stand scenarios from tests/harness.html
npm run probe:live-dom    # the real content script on live platform pages
npm run probe:platforms   # host reachability and composer markers
```

The stand `tests/harness.html` is a mock chat page without accounts: an input
field with a React-like `input` handler and a Send button that logs the text it is
sent; it loads the same files as `manifest.json`. Checking the extension in a live
Chrome (Load unpacked, ChatGPT and Claude) needs real accounts that this room does
not have, so that check is left to the person installing the extension, and no
live browser verification was performed here.

### What has not been verified

* The options page was never opened live in Chrome (the browser cannot start in
  the container, see below). Its behaviour is reproduced by tests running the real
  `options.html` / `options.js` in `jsdom`: the page markup is read from the file
  itself, the scripts are loaded in the same order as in the browser, and
  `chrome.storage` is replaced by a fake with `chrome.runtime.lastError`.
* Really sending a message on live platforms: the selectors come from the current
  pages, but interfaces change and this room has no accounts. The most likely
  place to break is ChatGPT/Claude, where the editor is ProseMirror and the Send
  button may stay disabled until a re-render (hence the 60 ms delay).
* Running the extension in a real Chrome: this room's container has neither
  `libglib-2.0` nor root rights, so a browser cannot start here and no screenshot
  of a chat page with the extension installed could be taken. Instead, the button
  geometry is checked by a test on the CSS cascade and by the placement rendering
  produced by `tools/render-placement.py`. Installing the extension is a manual
  step for a human (`chrome://extensions` → Load unpacked, see above).
* **The button size.** The earlier spec asks for the picture to be shown "at its
  current size as-is", but the `2372 × 772` desktop banner would run off the left
  edge of a 1280 px screen and cover the chat. At the owner's request the aspect
  ratio is kept and the height is capped at 57 px: `src/button.css` has
  `height: 57px` (plus `max-height: 57px`) with `width: auto`, so the browser
  derives the width from the source proportions — `2372 / 772 × 57 ≈ 175 px`. The
  width is deliberately not capped: ~175 px is the expected result. The picture is
  neither distorted nor cropped, and `src/button/button.png` stays a 1:1 PNG
  conversion of the original `.tif`: only the displayed size differs in CSS, while
  resizing or cropping the file is forbidden by the earlier spec and was not done.

## Out of scope

Deliberately out of scope: the prompt manager, folders and categories, search, the
`Cmd/Ctrl+Shift+P` hotkey, the context menu, a popup with a prompt list, a
multi-prompt manager with a sync catalogue, and publishing to the Chrome Web
Store. The single-prompt options page (`options.html`/`options.js`) is, on the
contrary, in scope: see the "Configuring the prompt" section.
