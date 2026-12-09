// Service worker for the mail client: shows a notification when new mail is pushed, and opens the message when it is tapped.
// It caches nothing, so no mail is ever kept on the device by this file.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let notice = {};
  try {
    notice = event.data ? event.data.json() : {};
  } catch {
    notice = {};
  }
  const title = typeof notice.title === "string" && notice.title ? notice.title : "New mail";
  const url = typeof notice.url === "string" && notice.url.startsWith("/mail/") ? notice.url : "/mail/inbox";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof notice.body === "string" ? notice.body : "",
      tag: typeof notice.tag === "string" ? notice.tag : undefined,
      icon: "/mail/icon-192.png",
      badge: "/mail/badge-96.png",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/mail/inbox", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).pathname.startsWith("/mail"));
      if (open) {
        await open.focus();
        if ("navigate" in open) return open.navigate(url);
      }
      return self.clients.openWindow(url);
    })(),
  );
});
