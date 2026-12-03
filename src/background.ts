/**
 * Service worker: opens the side panel. It never reads pages itself.
 * Clicking the icon, the shortcut (Alt+Shift+P) or the context-menu item gives the extension temporary
 * access to the current tab (activeTab); the page is read only when the user asks for it in the panel
 * (the context-menu item is such a request, so the panel reads the page right away).
 */

chrome.runtime.onInstalled.addListener((details) => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  chrome.contextMenus.create({
    id: "read-page",
    title: chrome.i18n.getMessage("menuReadPage"),
    contexts: ["page", "selection"],
  });
  if (details.reason === "install") chrome.runtime.openOptionsPage();
});

chrome.action.onClicked.addListener((tab) => {
  // must run synchronously in the click handler (user gesture)
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== "read-page" || !tab?.id) return;
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  chrome.storage.session.set({ pendingRead: { tabId: tab.id, at: Date.now() } });
});
