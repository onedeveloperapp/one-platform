/*
 * ONE's service worker: the browser's notices of the attendance screen (M7 of the plan, item A, round 1; migration
 * 0328). It shows the short notice the server encrypted for this device and opens what it points at. It keeps nothing
 * and answers no request of the pages: it is here for the notices alone.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

/** Only an address of ONE itself is opened from a notice. */
function hrefOf(value) {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : "/atendimento";
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "ONE";
  const body = typeof data.body === "string" ? data.body : "";
  const tag = typeof data.tag === "string" && data.tag ? data.tag : "one";
  const href = hrefOf(data.href);
  event.waitUntil(
    (async () => {
      // The attendance screen in front of the person tells them itself, with its sound.
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const watching = windows.some((client) => {
        try {
          return client.focused && client.visibilityState === "visible" && new URL(client.url).pathname === "/atendimento";
        } catch {
          return false;
        }
      });
      if (watching) return;
      await self.registration.showNotification(title, {
        body,
        tag,
        renotify: true,
        icon: "/brand/one-mark.png",
        badge: "/brand/one-mark.png",
        data: { href },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const href = hrefOf(event.notification.data && event.notification.data.href);
  event.waitUntil(
    (async () => {
      const target = new URL(href, self.location.origin).href;
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // A tab of ONE already open goes to the notice's address; else one is opened.
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        await client.focus();
        if ("navigate" in client) await client.navigate(target).catch(() => undefined);
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
