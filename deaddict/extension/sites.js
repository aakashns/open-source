globalThis.deaddictSites = (() => {
  const youtube = {
    "Watching": [
      ["related", "Hide Recommended Videos", "ytd-watch-flexy #related, ytd-watch-grid #related, #related ytd-watch-next-secondary-results-renderer"],
      ["comments", "Hide Comments", "ytd-watch-flexy #comments, ytd-comments#comments, ytd-watch-grid #comments"],
      ["chat", "Hide Live Chat", "ytd-watch-flexy #chat-container, ytd-live-chat-frame"],
      ["end", "Hide End Screen Suggestions", ".ytp-ce-element, .ytp-endscreen-content, .ytp-autonav-endscreen-upnext-container"]
    ],
    "Browsing": [
      ["home", "Hide Home Feed", "ytd-browse[page-subtype='home']"],
      ["shorts", "Hide Shorts", `
        ytd-reel-shelf-renderer, ytd-shorts, ytd-rich-section-renderer:has([is-shorts]),
        ytd-rich-item-renderer:has(a[href^="/shorts/"]),
        ytd-video-renderer:has(a[href^="/shorts/"]),
        ytd-guide-entry-renderer:has(a[href^="/shorts"]),
        ytd-mini-guide-entry-renderer:has(a[href^="/shorts"]),
        yt-tab-shape[tab-title="Shorts"], yt-shorts-lockup-view-model,
        ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2`],
      ["subscriptions", "Hide Subscriptions Feed", "ytd-browse[page-subtype='subscriptions']"],
      ["notifications", "Hide Notification Bell", "ytd-notification-topbar-button-renderer"],
      ["suggestions", "Hide Search Suggestions", ".ytSearchboxComponentSuggestionsContainer, .ytSearchboxComponentSuggestionsContainerWrapper, .gstl_50, yt-searchbox [role='listbox']"]
    ]
  };

  function newsSite(name, prefix, comments, pointsLabel) {
    return site(name, {
      "Browsing": [
        [prefix + "Comments", "Hide Comments", comments],
        [prefix + "Points", pointsLabel, ".score"]
      ]
    }, prefix + "Blocked", prefix + "Timer");
  }

  const hackerNews = newsSite("Hacker News", "hn", `
    .deaddict-separator, .comment-tree, .comtr, .athing:has(.comment), .comment, .commtext,
    form[action$="comment"], a[href^="newcomments"], a[href^="threads"],
    .subline > a[href^="item?"], .subtext > a[href^="item?"]`,
    "Hide Points");

  const lobsters = newsSite("Lobsters", "lobsters", `
    .comments_label, .mobile_comments, .comments, .comment, .comment_text,
    .comment_form_container, form[action="/comments"], nav a[href="/comments"]`,
    "Hide Upvote Counts");

  function site(name, groups, blockKey, timerKey) {
    groups["Time today"] = [[timerKey, "Show Timer"]];
    const features = Object.values(groups).flat();
    const defaults = Object.fromEntries(features.map(([id]) => [id, true]));
    defaults[blockKey] = true;
    const cornerKey = timerKey + "Corner";
    defaults[cornerKey] = "bottom-left";
    return { name, groups, features, defaults, blockKey, timerKey, cornerKey };
  }

  // Keep YouTube's original storage keys across upgrades.
  const sites = {
    "www.youtube.com": site("YouTube", youtube, "blocked", "youtubeTimer"),
    "news.ycombinator.com": hackerNews,
    "lobste.rs": lobsters
  };
  if (chrome.runtime.getURL("").startsWith("safari-web-extension:")) {
    // iPhone Safari normally lands on the mobile renderer, even for www links.
    const mobile = {
      related: "ytm-watch-next-secondary-results-renderer, ytm-item-section-renderer[data-content-type='related'], ytm-item-section-renderer[section-identifier='related-items']",
      comments: "ytm-comment-section-renderer, ytm-comments-entry-point-header-renderer, ytm-comment-thread-renderer, ytm-engagement-panel-section-list-renderer[target-id*='comments']",
      chat: "ytm-live-chat-frame, ytm-live-chat-replay, ytm-engagement-panel-section-list-renderer[target-id*='live-chat']",
      end: "ytm-endscreen, ytm-player-endscreen, ytm-autonav-endscreen",
      home: "[tab-identifier='FEwhat_to_watch']",
      shorts: "ytm-reel-shelf-renderer, ytm-shorts, div.pivot-shorts, ytm-pivot-bar-item-renderer:has(a[href^='/shorts']), ytm-video-with-context-renderer:has(a[href^='/shorts/'])",
      subscriptions: "[tab-identifier='FEsubscriptions']",
      notifications: "ytm-notification-topbar-button-renderer, ytm-mobile-topbar-renderer a[href^='/feed/notifications']",
      suggestions: "ytm-search-suggestion-renderer, ytm-search-suggestions, .searchbox-dropdown"
    };
    for (const feature of sites["www.youtube.com"].features) {
      if (mobile[feature[0]]) feature[2] += ", " + mobile[feature[0]];
    }
    sites["m.youtube.com"] = sites["www.youtube.com"];
  }
  return sites;
})();
