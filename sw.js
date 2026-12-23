// Offline support: the app shell is cached on install; content.json is
// refreshed from the network when online and served from cache when not.
const CACHE = "nihongo-v14";
const FETCH_TIMEOUT_MS = 2500;
const SHELL = ["./", "index.html", "styles.css", "app.js", "notebook.js", "walk.js", "backup.js", "daily.js", "placement.js", "reflex.js", "account.js", "account-view.js", "account-config.js", "content.json", "manifest.webmanifest", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  // Network first (fresh code and phrases when online), with a short timeout
  // falling back to cache on slow or offline connections.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  e.respondWith(
    // no-cache: revalidate with the server, so Pages' max-age never serves stale code.
    fetch(e.request, { cache: "no-cache", signal: controller.signal })
      .then((res) => {
        clearTimeout(timer);
        if (res.status === 200) {
          const copy = res.clone();
          e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}));
        }
        return res;
      })
      .catch(() => {
        clearTimeout(timer);
        return caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || (e.request.mode === "navigate" ? caches.match("index.html").then((p) => p || Response.error()) : Response.error()));
      })
  );
});
