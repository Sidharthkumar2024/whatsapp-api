const cacheName = "nexaflow-browser-push";
const deviceRecord = "/nexa-browser-push/device";
const noticeTag = "nexaflow-inbox";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data?.json()?.data;
  } catch {
    return;
  }
  if (data?.kind !== "nexaflow-browser-notification") return;

  event.waitUntil((async () => {
    const record = await caches.match(deviceRecord, { cacheName });
    if (!record || (await record.json()).enabled !== true) return;
    await self.registration.showNotification("New WhatsApp message", {
      body: "Open your Inbox to view it.",
      tag: noticeTag,
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  if (event.notification.tag !== noticeTag) return;
  event.notification.close();
  event.waitUntil((async () => {
    const destination = new URL("/inbox", self.location.origin).href;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const inbox = windows.find(({ url }) => url === destination);
    if (inbox) await inbox.focus();
    else await self.clients.openWindow(destination);
  })());
});
