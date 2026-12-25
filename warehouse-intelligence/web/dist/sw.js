/* Keeps the app itself on the phone, so that it opens without a connection; shows messages; takes shared bills.
   Records and pictures are never kept here: they belong to the person who is signed in. */
const KEEP = "godown-df1226ccb201";
const FILES = ["/assets/eye-worker-Bn5L4SlB.js","/assets/index-BR1tCjRa.css","/assets/index-C4JTHbMz.js","/assets/inter-cyrillic-ext-wght-normal-msQlbvh4.woff2","/assets/inter-cyrillic-wght-normal-2agz58b6.woff2","/assets/inter-greek-ext-wght-normal-B3KD7d9_.woff2","/assets/inter-greek-wght-normal-Cya7PFu9.woff2","/assets/inter-latin-ext-wght-normal-D1UEuuI2.woff2","/assets/inter-latin-wght-normal-B-_oQOMI.woff2","/assets/inter-vietnamese-wght-normal-DhWuCktV.woff2","/assets/plus-jakarta-sans-cyrillic-ext-wght-normal-lLTsRRxN.woff2","/assets/plus-jakarta-sans-latin-ext-wght-normal-DmpS2jIq.woff2","/assets/plus-jakarta-sans-latin-wght-normal-eXO_dkmS.woff2","/assets/plus-jakarta-sans-vietnamese-wght-normal-qRpaaN48.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(KEEP)
      .then((c) => c.addAll(["/", "/icon.svg", "/icon-192.png", "/manifest.webmanifest", ...FILES]))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((all) => Promise.all(all.filter((k) => k.startsWith("godown-") && k !== KEEP).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** "Share, Godown" in WhatsApp: the photo or PDF of a bill goes straight to the reader. */
async function shared(request) {
  let sent = 0;
  try {
    const form = await request.formData();
    for (const file of form.getAll("bill")) {
      if (typeof file === "string") continue;
      const body = new FormData();
      body.set("file", file);
      body.set("source", "share");
      const r = await fetch("/api/bills", { method: "POST", body, headers: { "X-From": "wi" } });
      if (r.ok) sent += 1;
    }
  } catch {
    // The page says it.
  }
  return Response.redirect(`/bills?shared=${sent}`, 303);
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === "POST" && url.pathname === "/share") return e.respondWith(shared(e.request));
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  if (e.request.mode === "navigate") return e.respondWith(fetch(e.request).catch(() => caches.match("/")));
  e.respondWith(caches.match(e.request).then((kept) => kept ?? fetch(e.request)));
});

self.addEventListener("push", (e) => {
  let m = {};
  try {
    m = e.data.json();
  } catch {
    return;
  }
  e.waitUntil(self.registration.showNotification(m.title || "Godown", { body: m.body || "", tag: m.tag || undefined, icon: "/icon-192.png", badge: "/icon-192.png", data: { link: m.link || "/" } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  // Only a page of this app is ever opened.
  const link = new URL(e.notification.data?.link || "/", location.origin);
  const to = link.origin === location.origin ? link.href : location.origin;
  e.waitUntil(
    self.clients.matchAll({ type: "window" }).then((open) => {
      const own = open.find((c) => new URL(c.url).origin === location.origin);
      return own ? own.focus().then((c) => c.navigate(to)) : self.clients.openWindow(to);
    }),
  );
});
