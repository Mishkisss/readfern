/*
 * Reader View — background service worker.
 *
 * The extension has no persistent content script: everything is injected on
 * demand when the user asks for it (toolbar click, context menu or keyboard
 * shortcut). This keeps the permission surface to `activeTab` + `scripting`
 * and means nothing runs on pages the reader is never opened on.
 */

const CONTENT_FILES = ['src/Readability.js', 'src/content.js'];

// Styles that hide the underlying page while the reader overlay is open.
// Kept here so it is applied through the browser's own CSS injection, which
// survives DOM changes made by the page afterwards.
const PAGE_CSS = `
html.rr-page-hidden,
html.rr-page-hidden > body {
  overflow: hidden !important;
}
html.rr-page-hidden > body {
  display: none !important;
}
`;

/**
 * Inject the reader into a tab, or toggle it if it is already there.
 * @param {chrome.tabs.Tab} tab
 */
async function toggleReader(tab) {
  if (!tab || typeof tab.id !== 'number') {
    return;
  }

  // Fast path: the content script is already alive in this tab, let it decide
  // whether to open or close. If there is no listener we get an error and fall
  // through to injection.
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'RR_TOGGLE' });
    if (response && response.ok) {
      return;
    }
  } catch (error) {
    // No content script in this tab yet — that is the normal first-run path.
  }

  try {
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id },
      css: PAGE_CSS
    });
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: CONTENT_FILES
    });
  } catch (error) {
    // Restricted pages (chrome://, the store, the start page) reject
    // injection. There is nothing to do there, so fail quietly.
    console.debug('Reader View: injection not allowed on this page', error);
  }
}

chrome.action.onClicked.addListener(toggleReader);

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'toggle-reader') {
    toggleReader(tab);
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: 'rr-open',
    title: chrome.i18n.getMessage('ctxOpen') || 'Open in Reader View',
    contexts: ['page', 'selection', 'link']
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === 'rr-open') {
    toggleReader(tab);
  }
});
