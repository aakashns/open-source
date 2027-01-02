// Safari loads sites.js before this script in its nonpersistent background page.
if (typeof importScripts === "function") importScripts("sites.js");

// Manifest content scripts only run on future navigations.
chrome.runtime.onInstalled.addListener(async () => {
  const [script] = chrome.runtime.getManifest().content_scripts;
  const tabs = await chrome.tabs.query({ url: script.matches });
  await Promise.allSettled(tabs.filter(tab => !tab.discarded).map(tab =>
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: script.js
    })
  ));
});

// Each visible timer registers for the lifetime of its page. Only one can
// own the clock, even when unblocking restores several tabs at once.
const visible = new Map();
let openPopups = 0;
let active;
let pending = Promise.resolve();

async function foreground() {
  if (!visible.size) return;
  const window = await chrome.windows.getLastFocused();
  // The action popup takes focus from its browser window. Query Chrome so
  // this also works if the worker started after the popup opened.
  if (window.focused === false) {
    if (chrome.runtime.getContexts) {
      const popups = await chrome.runtime.getContexts({ contextTypes: ["POPUP"] });
      if (!popups.length) return;
    } else if (!openPopups) return;
  }
  const [tab] = await chrome.tabs.query({ active: true, windowId: window.id });
  return visible.get(tab?.id);
}

async function checkpoint(timer, now, running) {
  const day = new Date(now).setHours(0, 0, 0, 0);
  const { key, port, tabId } = timer;
  const saved = (await chrome.storage.local.get(key))[key];
  const elapsed = Math.max(0, now - Math.max(timer.started ?? now, day));
  const total = (saved?.day === day ? saved.total : 0) + elapsed;
  if (elapsed) await chrome.storage.local.set({ [key]: { day, total } });
  timer.started = running ? now : null;
  if (visible.get(tabId) === timer) {
    port.postMessage({ day, total, started: timer.started });
  }
}

// Serialize handoffs so the next tab reads the previous tab’s final total.
function refresh(requester) {
  const now = Date.now();
  pending = pending.then(async () => {
    const next = await foreground();
    const changed = next !== active;
    if (changed && active) await checkpoint(active, now, false);
    active = next;
    if (active && (changed || requester === active)) await checkpoint(active, now, true);
    if (requester && requester !== active && visible.get(requester.tabId) === requester) {
      await checkpoint(requester, now, false);
    }
  }).catch(error => console.error("Timer update failed", error));
}

chrome.runtime.onConnect.addListener(port => {
  if (port.name === "popup") {
    openPopups++;
    refresh();
    port.onDisconnect.addListener(() => {
      openPopups--;
      refresh();
    });
    return;
  }
  const host = new URL(port.sender.url).hostname;
  if (port.name !== "timer" || !Object.hasOwn(globalThis.deaddictSites, host)) return;
  const tabId = port.sender.tab.id;
  const timer = { port, tabId, key: (host === "m.youtube.com" ? "www.youtube.com" : host) + ".today", started: null };
  visible.set(tabId, timer);
  port.onMessage.addListener(() => refresh(timer));
  port.onDisconnect.addListener(() => {
    if (visible.get(tabId) === timer) visible.delete(tabId);
    refresh();
  });
  refresh(timer);
});

chrome.tabs.onActivated.addListener(() => refresh());
chrome.windows.onFocusChanged?.addListener(() => refresh());
// The page can disconnect before its window closes, with no later focus event.
chrome.windows.onRemoved?.addListener(() => refresh());
