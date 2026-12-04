# Paperlight Reader

Distraction-free reader mode for the browser. Turns any article into a calm,
clutter-free reading view — no ads, no sidebars, no pop-ups.

Built on [Mozilla's Readability](https://github.com/mozilla/readability) (Apache 2.0),
the same library behind Firefox Reader View.

## Principles

- **Zero network requests.** No analytics, no tracking, no accounts, no telemetry.
  Everything runs on the device.
- **Minimal permissions.** `activeTab` + `scripting` means nothing runs until you
  open the reader. No standing host permissions.
- **Readable source.** No minification, no obfuscation — the code is meant to be
  reviewed.

## Features

| Control | What it does |
| --- | --- |
| Light / Sepia / Dark | Reading theme |
| A− / A+ | Text size (14–26 px) |
| Sans / Serif / Mono | Typeface |
| − / + | Column width: narrow, normal, wide |
| ▶ Listen | Read aloud via the browser's built-in speech synthesis |

Your original page is hidden, never destroyed — closing the reader restores the
tab exactly as it was, scroll position included.

## Keyboard

- <kbd>Alt</kbd> + <kbd>R</kbd>` — toggle reader view
- <kbd>Esc</kbd> — close reader view

## Project layout

```
manifest.json          MV3 manifest
src/background.js      on-demand injection, context menu, commands
src/content.js         reader UI (shadow DOM), settings, sanitiser
src/Readability.js     Mozilla Readability (Apache 2.0, unmodified)
icons/                 16 / 48 / 128 px
_locales/en/           store listing strings
docs/                  GitHub Pages: support page + privacy policy
tools/gen-icons.ps1    regenerates the icons
```

## Load unpacked

1. Open `opera://extensions` (or `chrome://extensions`)
2. Enable **Developer mode**
3. **Load unpacked** → select this folder

## Privacy

See [docs/privacy.html](docs/privacy.html). Short version: no data is collected,
stored off-device, or transmitted.

## License

Source in this repository is under the MIT license, except `src/Readability.js`,
which is © Mozilla and licensed under Apache 2.0.
