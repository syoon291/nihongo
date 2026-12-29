// Offline support: the app shell is cached on install; content.json is
// refreshed from the network when online and served from cache when not.
const CACHE_VERSION = 16;
const CACHE = `nihongo-v${CACHE_VERSION}`;
const FETCH_TIMEOUT_MS = 2500;
const SHELL = ["./", "index.html", "styles.css", "app.js", "notebook.js", "walk.js", "backup.js", "daily.js", "placement.js", "reflex.js", "account.js", "account-view.js", "account-config.js", "content.json", "manifest.webmanifest", "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting())
  );
});

// All apps on this Pages origin share CacheStorage. A newer worker may also
// have installed its shell by the time this one activates.
function isOlderShell(name) {
  const match = /^nihongo-v([1-9]\d*)$/.exec(name);
  return match && Number(match[1]) < CACHE_VERSION;
}

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter(isOlderShell).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.registration.scope)) return;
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
      .catch(async () => {
        clearTimeout(timer);
        const hit = await caches.match(e.request, { cacheName: CACHE, ignoreSearch: true });
        if (hit) return hit;
        if (e.request.mode !== "navigate") return Response.error();
        return (await caches.match("index.html", { cacheName: CACHE })) || Response.error();
      })
  );
});
