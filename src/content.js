/*
 * Paperlight Reader — content script.
 *
 * Injected on demand by the background worker. It extracts the article with
 * Mozilla's Readability (loaded just before this file) and renders it inside
 * a shadow root, so the host page's CSS and scripts cannot touch the reading
 * view.
 *
 * The original page is only hidden (a class on <html>), never destroyed, so
 * closing the reader restores the tab exactly as it was, scroll position
 * included.
 */

(() => {
  'use strict';

  // The background script only injects when it cannot reach a listener, but
  // guard against a double injection anyway. On a repeat injection we simply
  // make sure the reader is open, since that is what the user asked for.
  if (globalThis.__paperlightContentLoaded) {
    if (typeof globalThis.__paperlightOpen === 'function') {
      globalThis.__paperlightOpen();
    }
    return;
  }
  globalThis.__paperlightContentLoaded = true;

  const HOST_ID = 'paperlight-reader-host';
  const HIDDEN_CLASS = 'rr-hidden';

  const THEMES = {
    light: {
      bg: '#ffffff', fg: '#1a1d21', muted: '#6b7280', accent: '#1d4ed8',
      border: '#e5e7eb', bar: 'rgba(255,255,255,0.94)', code: '#f3f4f6'
    },
    sepia: {
      bg: '#f7eedd', fg: '#4b3b2a', muted: '#8a7458', accent: '#a16207',
      border: '#e3d6bc', bar: 'rgba(247,238,221,0.94)', code: '#efe3cb'
    },
    dark: {
      bg: '#16181d', fg: '#e5e7eb', muted: '#9ca3af', accent: '#60a5fa',
      border: '#2d3139', bar: 'rgba(22,24,29,0.94)', code: '#22252c'
    }
  };

  const FONTS = {
    sans: `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`,
    serif: `Georgia, "Times New Roman", Times, serif`,
    mono: `ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace`
  };

  const WIDTHS = { narrow: 560, normal: 680, wide: 820 };
  const SIZE_MIN = 14;
  const SIZE_MAX = 26;

  const DEFAULTS = { theme: 'sepia', font: 'serif', size: 18, width: 'normal' };

  let settings = { ...DEFAULTS };
  let host = null;
  let shadow = null;
  let pageScrollY = 0;
  let articleText = '';
  let article = null;
  let onDocKey = null;

  /* ------------------------------------------------------------------ storage */

  function loadSettings() {
    return new Promise((resolve) => {
      try {
        chrome.storage.local.get(DEFAULTS, (stored) => {
          if (chrome.runtime.lastError) {
            resolve({ ...DEFAULTS });
            return;
          }
          resolve({ ...DEFAULTS, ...stored });
        });
      } catch (error) {
        resolve({ ...DEFAULTS });
      }
    });
  }

  function saveSettings(patch) {
    settings = { ...settings, ...patch };
    try {
      chrome.storage.local.set(patch);
    } catch (error) {
      // Storage can be unavailable on restricted pages; settings still apply
      // for the lifetime of this reader session.
    }
  }

  /* ------------------------------------------------------------------ article */

  function extractArticle() {
    if (typeof Readability !== 'function') {
      return null;
    }
    try {
      const clone = document.cloneNode(true);
      return new Readability(clone).parse();
    } catch (error) {
      console.debug('Paperlight: Readability failed', error);
      return null;
    }
  }

  /**
   * Strip anything that can execute code or pull in third-party content.
   * Readability's output comes from the page, so it is treated as untrusted.
   */
  function sanitize(html) {
    const template = document.createElement('template');
    template.innerHTML = html;

    const fragment = template.content;
    const dropped = [
      'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta',
      'base', 'form', 'input', 'button', 'select', 'textarea', 'noscript'
    ];
    dropped.forEach((tag) => {
      fragment.querySelectorAll(tag).forEach((node) => node.remove());
    });

    fragment.querySelectorAll('*').forEach((element) => {
      Array.from(element.attributes).forEach((attribute) => {
        const name = attribute.name.toLowerCase();
        const value = String(attribute.value || '').trim().toLowerCase();
        if (name.startsWith('on')) {
          element.removeAttribute(attribute.name);
        } else if (
          (name === 'href' || name === 'src') &&
          (value.startsWith('javascript:') || value.startsWith('data:text/html'))
        ) {
          element.removeAttribute(attribute.name);
        }
      });
      if (element.tagName === 'A') {
        element.setAttribute('target', '_blank');
        element.setAttribute('rel', 'noopener noreferrer');
      }
    });

    return fragment;
  }

  /* ------------------------------------------------------------------ styles */

  function layoutCss() {
    const t = THEMES[settings.theme] || THEMES.light;
    return `
      * { box-sizing: border-box; }

      .pl-bar {
        position: sticky;
        top: 0;
        z-index: 2;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        padding: 9px 14px;
        background: ${t.bar};
        border-bottom: 1px solid ${t.border};
        font-family: ${FONTS.sans};
        font-size: 13px;
        color: ${t.fg};
      }

      .pl-track {
        position: absolute;
        left: 0;
        right: 0;
        bottom: -1px;
        height: 2px;
        background: transparent;
      }
      .pl-track > i {
        display: block;
        height: 100%;
        width: 0;
        background: ${t.accent};
        transition: width 0.1s linear;
      }

      .pl-seg {
        display: inline-flex;
        border: 1px solid ${t.border};
        border-radius: 7px;
        overflow: hidden;
      }
      .pl-seg > button {
        appearance: none;
        border: 0;
        background: transparent;
        color: ${t.muted};
        font: inherit;
        padding: 5px 9px;
        cursor: pointer;
        white-space: nowrap;
      }
      .pl-seg > button + button { border-left: 1px solid ${t.border}; }
      .pl-seg > button:hover { background: ${t.code}; color: ${t.fg}; }
      .pl-seg > button.is-on {
        background: ${t.accent};
        color: #fff;
      }

      .pl-spacer { flex: 1 1 auto; }

      .pl-plain {
        appearance: none;
        border: 1px solid ${t.border};
        background: transparent;
        color: ${t.fg};
        font: inherit;
        padding: 5px 11px;
        border-radius: 7px;
        cursor: pointer;
      }
      .pl-plain:hover { background: ${t.code}; }
      .pl-plain.is-on {
        background: ${t.accent};
        border-color: ${t.accent};
        color: #fff;
      }

      .pl-scroll {
        max-width: ${WIDTHS[settings.width] || WIDTHS.normal}px;
        margin: 0 auto;
        padding: 34px 22px 90px;
        font-family: ${FONTS[settings.font] || FONTS.serif};
        font-size: ${settings.size}px;
        line-height: 1.68;
        color: ${t.fg};
      }

      .pl-title {
        font-size: 1.9em;
        line-height: 1.24;
        font-weight: 700;
        margin: 0 0 0.35em;
        letter-spacing: -0.01em;
      }
      .pl-meta {
        font-family: ${FONTS.sans};
        font-size: 0.82em;
        color: ${t.muted};
        margin-bottom: 1.7em;
        padding-bottom: 1.1em;
        border-bottom: 1px solid ${t.border};
      }
      .pl-meta span + span::before { content: ' · '; }

      .pl-body img { max-width: 100%; height: auto; }
      .pl-body a { color: ${t.accent}; }
      .pl-body p { margin: 0 0 1em; }
      .pl-body h2, .pl-body h3, .pl-body h4 {
        line-height: 1.3;
        margin: 1.7em 0 0.6em;
      }
      .pl-body ul, .pl-body ol { margin: 0 0 1em; padding-left: 1.4em; }
      .pl-body li { margin-bottom: 0.35em; }
      .pl-body blockquote {
        margin: 1.2em 0;
        padding: 0.1em 0 0.1em 1em;
        border-left: 3px solid ${t.accent};
        color: ${t.muted};
      }
      .pl-body pre {
        overflow-x: auto;
        padding: 13px 15px;
        background: ${t.code};
        border-radius: 9px;
        font-size: 0.88em;
      }
      .pl-body code { font-family: ${FONTS.mono}; font-size: 0.9em; }
      .pl-body figure { margin: 1.4em 0; }
      .pl-body figcaption {
        font-family: ${FONTS.sans};
        font-size: 0.8em;
        color: ${t.muted};
        margin-top: 0.5em;
      }
      .pl-body table {
        display: block;
        overflow-x: auto;
        border-collapse: collapse;
        margin: 1.2em 0;
        font-size: 0.92em;
      }
      .pl-body th, .pl-body td {
        border: 1px solid ${t.border};
        padding: 7px 11px;
        text-align: left;
      }
      .pl-body hr { border: 0; border-top: 1px solid ${t.border}; margin: 2em 0; }

      .pl-empty {
        max-width: 540px;
        margin: 16vh auto 0;
        padding: 0 24px;
        text-align: center;
        font-family: ${FONTS.sans};
        font-size: 16px;
        line-height: 1.6;
        color: ${t.muted};
      }
      .pl-empty button {
        margin-top: 18px;
        appearance: none;
        border: 1px solid ${t.border};
        background: transparent;
        color: ${t.fg};
        font: inherit;
        padding: 8px 16px;
        border-radius: 8px;
        cursor: pointer;
      }
    `;
  }

  /* ------------------------------------------------------------------ render */

  function toolbarHtml() {
    const chip = (key, value, label) =>
      `<button data-k="${key}" data-v="${value}" class="${
        String(settings[key]) === value ? 'is-on' : ''
      }">${label}</button>`;

    return `
      <div class="pl-bar">
        <div class="pl-seg" role="group" aria-label="Theme">
          ${chip('theme', 'light', 'Light')}
          ${chip('theme', 'sepia', 'Sepia')}
          ${chip('theme', 'dark', 'Dark')}
        </div>

        <div class="pl-seg" role="group" aria-label="Text size">
          <button data-k="size" data-v="-1" aria-label="Smaller text">A&minus;</button>
          <button data-k="size" data-v="1" aria-label="Larger text">A+</button>
        </div>

        <div class="pl-seg" role="group" aria-label="Font">
          ${chip('font', 'sans', 'Sans')}
          ${chip('font', 'serif', 'Serif')}
          ${chip('font', 'mono', 'Mono')}
        </div>

        <div class="pl-seg" role="group" aria-label="Column width">
          <button data-k="width" data-v="-1" aria-label="Narrower column">&minus;</button>
          <button data-k="width" data-v="1" aria-label="Wider column">+</button>
        </div>

        <span class="pl-spacer"></span>

        <button class="pl-plain" data-k="listen">&#9654; Listen</button>
        <button class="pl-plain" data-k="close" aria-label="Close reader">&#10005;</button>
        <div class="pl-track"><i id="pl-progress"></i></div>
      </div>
    `;
  }

  function metaHtml(article) {
    const bits = [];
    if (article.siteName) bits.push(`<span>${escapeHtml(article.siteName)}</span>`);
    if (article.byline) bits.push(`<span>${escapeHtml(article.byline)}</span>`);
    if (article.publishedTime) {
      const date = new Date(article.publishedTime);
      if (!Number.isNaN(date.getTime())) {
        bits.push(`<span>${date.toLocaleDateString(undefined, {
          year: 'numeric', month: 'short', day: 'numeric'
        })}</span>`);
      }
    }
    const words = (article.textContent || '').trim().split(/\s+/).length;
    if (words > 0) {
      bits.push(`<span>${Math.max(1, Math.round(words / 220))} min read</span>`);
    }
    return bits.length ? `<div class="pl-meta">${bits.join('')}</div>` : '';
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function render() {
    if (!shadow) {
      return;
    }
    const keepScroll = host.scrollTop;
    const current = article;
    let body;

    if (!current) {
      body = `
        <div class="pl-empty">
          <div>This page does not contain enough article text to open in reader view.</div>
          <button data-k="close">Back to page</button>
        </div>
      `;
      articleText = '';
    } else {
      articleText = current.textContent || '';
      body = `
        <div class="pl-scroll">
          <h1 class="pl-title">${escapeHtml(current.title || document.title || '')}</h1>
          ${metaHtml(current)}
          <div class="pl-body"></div>
        </div>
      `;
    }

    shadow.innerHTML = `<style>${layoutCss()}</style>${toolbarHtml()}${body}`;

    if (current) {
      shadow.querySelector('.pl-body').appendChild(sanitize(current.content));
    }

    host.scrollTop = keepScroll;
    updateProgress();
  }

  /* ------------------------------------------------------------------ actions */

  function stepSetting(key, delta, values) {
    const index = values.indexOf(settings[key]);
    const next = Math.min(values.length - 1, Math.max(0, index + delta));
    if (next !== index) {
      saveSettings({ [key]: values[next] });
      render();
    }
  }

  function handleClick(event) {
    const button = event.target.closest('button[data-k]');
    if (!button) {
      return;
    }
    const key = button.dataset.k;
    const value = button.dataset.v;

    switch (key) {
      case 'theme':
      case 'font':
        if (settings[key] !== value) {
          saveSettings({ [key]: value });
          render();
        }
        break;

      case 'width':
        stepSetting('width', Number(value), ['narrow', 'normal', 'wide']);
        break;

      case 'size': {
        const next = Math.min(
          SIZE_MAX,
          Math.max(SIZE_MIN, settings.size + Number(value))
        );
        if (next !== settings.size) {
          saveSettings({ size: next });
          render();
        }
        break;
      }

      case 'listen':
        toggleSpeech(button);
        break;

      case 'close':
        close();
        break;

      default:
        break;
    }
  }

  /* --------------------------------------------------------------- read aloud */

  function toggleSpeech(button) {
    const synthesis = window.speechSynthesis;
    if (!synthesis) {
      return;
    }
    if (synthesis.speaking || synthesis.pending) {
      synthesis.cancel();
      button.classList.remove('is-on');
      button.innerHTML = '&#9654; Listen';
      return;
    }
    if (!articleText) {
      return;
    }
    const utterance = new SpeechSynthesisUtterance(articleText);
    utterance.lang = document.documentElement.lang || navigator.language || 'en';
    utterance.onend = () => {
      const current = shadow && shadow.querySelector('[data-k="listen"]');
      if (current) {
        current.classList.remove('is-on');
        current.innerHTML = '&#9654; Listen';
      }
    };
    synthesis.speak(utterance);
    button.classList.add('is-on');
    button.innerHTML = '&#9632; Stop';
  }

  function stopSpeech() {
    try {
      window.speechSynthesis.cancel();
    } catch (error) {
      // Not every browser exposes speechSynthesis consistently.
    }
  }

  /* ------------------------------------------------------------------ scroll */

  function updateProgress() {
    if (!shadow || !host) {
      return;
    }
    const bar = shadow.getElementById('pl-progress');
    if (!bar) {
      return;
    }
    const total = host.scrollHeight - host.clientHeight;
    const ratio = total > 0 ? host.scrollTop / total : 0;
    bar.style.width = `${Math.min(100, Math.max(0, ratio * 100))}%`;
  }

  /* ------------------------------------------------------------- open / close */

  async function open() {
    if (host) {
      return;
    }
    settings = await loadSettings();
    pageScrollY = window.scrollY;

    // Extract while the page is still visible: Readability inspects node
    // visibility, and it would find nothing once <body> is hidden below.
    article = extractArticle();

    host = document.createElement('div');
    host.id = HOST_ID;
    host.tabIndex = -1;

    // Layout lives inline so that page styles cannot dislodge the overlay;
    // page rules lose to inline declarations.
    const t = THEMES[settings.theme] || THEMES.light;
    host.style.cssText = [
      'position:fixed', 'inset:0', 'display:block', 'overflow:auto',
      'z-index:2147483647', 'margin:0', 'padding:0', 'border:0',
      `background:${t.bg}`, `color:${t.fg}`,
      `font-family:${FONTS[settings.font] || FONTS.serif}`,
      `font-size:${settings.size}px`
    ].join(';');

    shadow = host.attachShadow({ mode: 'open' });
    document.documentElement.appendChild(host);
    document.documentElement.classList.add(HIDDEN_CLASS);

    host.addEventListener('scroll', updateProgress, { passive: true });
    shadow.addEventListener('click', handleClick);

    onDocKey = (event) => {
      if (event.key === 'Escape') {
        close();
      }
    };
    document.addEventListener('keydown', onDocKey, true);

    render();
    host.focus({ preventScroll: true });
  }

  function close() {
    stopSpeech();
    if (onDocKey) {
      document.removeEventListener('keydown', onDocKey, true);
      onDocKey = null;
    }
    if (host) {
      host.removeEventListener('scroll', updateProgress);
      if (shadow) {
        shadow.removeEventListener('click', handleClick);
      }
      host.remove();
      host = null;
      shadow = null;
    }
    document.documentElement.classList.remove(HIDDEN_CLASS);
    window.scrollTo(0, pageScrollY);
    article = null;
    articleText = '';
  }

  async function toggle() {
    if (host) {
      close();
      return false;
    }
    await open();
    return true;
  }

  /* ----------------------------------------------------------------- messages */

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || typeof message.type !== 'string' || !message.type.startsWith('RR_')) {
      return undefined;
    }
    if (message.type === 'RR_TOGGLE') {
      toggle()
        .then((openNow) => sendResponse({ ok: true, open: openNow }))
        .catch(() => sendResponse({ ok: false }));
      return true; // keep the channel open for the async response
    }
    if (message.type === 'RR_GET_STATE') {
      sendResponse({ ok: true, open: Boolean(host) });
      return false;
    }
    sendResponse({ ok: false });
    return false;
  });

  // Keep the reader in sync if the user changes settings in another tab.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !host) {
      return;
    }
    let changed = false;
    Object.keys(changes).forEach((key) => {
      if (key in settings) {
        settings[key] = changes[key].newValue;
        changed = true;
      }
    });
    if (changed) {
      render();
    }
  });

  globalThis.__paperlightOpen = open;

  // Reaching this point means the user just asked for the reader.
  open().catch((error) => {
    console.debug('Paperlight: could not open', error);
  });
})();
