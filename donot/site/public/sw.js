const version = "0.6.0";
// Keep the existing registration for reminders and retire older offline copies.
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("donot-")) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

// Older open pages ask the new worker whether they need to reload.
self.addEventListener("message", event => {
  if (event.data === "version") event.source.postMessage({ version });
});

self.addEventListener("push", event => {
  event.waitUntil(self.registration.showNotification("Do Not", {
    body: "Time for your daily check-in.",
    icon: "/icon-192.png?v=" + version,
    tag: "daily-check-in",
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const [window] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    return window ? window.focus() : self.clients.openWindow("/");
  })());
});
