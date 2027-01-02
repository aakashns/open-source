// Installation can overlap with a normal page load.
if (!globalThis.deaddictAttached) {
  globalThis.deaddictAttached = true;
  const { features, defaults, blockKey, timerKey, cornerKey } = globalThis.deaddictSites[location.hostname];
  const youtube = blockKey === "blocked";
  const styleId = youtube ? "deaddict-youtube" : "deaddict-news";
  const style = document.getElementById(styleId) ?? document.createElement("style");
  style.id = styleId;
  const settings = { ...defaults };
  let timer;

  function guardShorts() {
    if (!settings.blocked && settings.shorts && /^\/shorts(\/|$)/.test(location.pathname)) {
      location.replace("/");
    }
  }

  function updateMetadata() {
    // Hacker News leaves the pipe before each discussion link in a bare text node.
    if (settings.hnComments) {
      for (const link of document.querySelectorAll('.pagetop a[href^="newcomments"], .pagetop a[href^="threads"], .subline > a[href^="item?"]')) {
        const pipe = link.previousSibling;
        if (pipe?.nodeType !== Node.TEXT_NODE || pipe.data.trim() !== "|") continue;
        const separator = document.createElement("span");
        separator.className = "deaddict-separator";
        pipe.replaceWith(separator);
        separator.append(pipe);
      }
    }
    // Some Lobsters votes also show the score on hover.
    if (settings.lobstersPoints) {
      for (const button of document.querySelectorAll(".upvoter[title]")) {
        button.dataset.deaddictTitle = button.title;
        button.removeAttribute("title");
      }
    } else if (location.hostname === "lobste.rs") {
      for (const button of document.querySelectorAll(".upvoter[data-deaddict-title]")) {
        button.title = button.dataset.deaddictTitle;
        delete button.dataset.deaddictTitle;
      }
    }
  }

  function apply() {
    if (timer && (!settings[timerKey] || settings[blockKey])) {
      timer.stop();
      timer = null;
    }
    if (settings[blockKey]) {
      location.replace(chrome.runtime.getURL("blocked.html") + "#" + location.href);
      return;
    }
    let css = features.filter(([id, , selectors]) => selectors && settings[id])
      .map(([, , selectors]) => `${selectors} { display: none !important; }`)
      .join("\n");
    // Lobsters puts the number inside the vote button. Keep its ::before arrow usable.
    if (settings.lobstersPoints) css += ".upvoter { font-size: 0 !important; }";
    if (settings[timerKey]) {
      timer ??= globalThis.deaddictTimer();
      timer.setCorner(settings[cornerKey]);
    }
    style.textContent = css;
    if (!style.isConnected) document.documentElement.append(style);
    if (youtube) guardShorts();
    else if (document.readyState !== "loading") updateMetadata();
  }

  chrome.storage.local.get(defaults).then(saved => {
    Object.assign(settings, saved);
    apply();
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const ids = Object.keys(changes).filter(id => id in defaults);
      if (!ids.length) return;
      for (const id of ids) settings[id] = changes[id].newValue ?? defaults[id];
      apply();
    });
    if (youtube) {
      document.addEventListener("yt-navigate-finish", apply);
      // Mobile YouTube uses this window event even before Safari supports window.navigation.
      window.addEventListener("state-navigateend", guardShorts);
      window.navigation?.addEventListener("currententrychange", guardShorts);
    } else if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", updateMetadata, { once: true });
    }
  });
}
