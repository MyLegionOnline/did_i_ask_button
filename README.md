# Did I Ask? — Chrome extension

## What it is

A joke extension for Chrome (Manifest V3). On the pages of the supported AI chats
a floating picture button appears in the top-right corner of the page. One click
on it inserts a prepared prompt into the input box and sends it to the chat right
away — a tongue-in-cheek way to stop a model that answered something you never
asked for.

No popups, modals or extra windows: the action happens right on the chat page.

## What it does

The click does two things in one go: it drops the prepared prompt into the chat's
input field and submits it. That is all — no menu, no extra window, and nothing
happens on pages that are not a supported AI chat.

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

## Install (Load unpacked)

1. Download or clone this repository to disk.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (the switch in the top-right corner of the page).
4. Click **Load unpacked**.
5. Select the **repository root folder** — the one that contains `manifest.json`
   (the root itself, not `src/`).
6. "Did I Ask?" appears in the list. Make sure it is enabled, then open any of the
   supported platforms — the button is there in the top-right corner of the chat.

The prompt is baked into the code, but you can look at it and rewrite it: on
`chrome://extensions` open the extension's **Details → Extension options**.
