// Offline support: the app shell is cached on install; content.json is
// refreshed from the network when online and served from cache when not.
const CACHE_VERSION = 17;
const CACHE = `nihongo-v${CACHE_VERSION}`;
const FETCH_TIMEOUT_MS = 2500;
const SHELL = [
  "./", "index.html", "styles.css", "app.js",
  "notebook.js", "walk.js", "wall.js", "backup.js",
  "daily.js", "placement.js", "reflex.js", "account.js",
  "account-view.js", "account-config.js", "content.json", "manifest.webmanifest",
  "icons/icon.svg", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png",
  "practice/storage.js", "practice/common.css", "practice/conversations.js", "practice/listen.html", "practice/playback.js",
  "practice/recordings.json", "practice/rehearsal.js", "practice/speak.css", "practice/speak.html",
  "practice/speak.js", "practice/trial.js", "practice/voice.css", "practice/voice.js"
];
// Recordings for conversation practice, the phrase wall and the comparison,
// plus ready-to-print sheets. One unavailable file must not block an update.
const MEDIA = [
  "audio/b1-04.mp3", "audio/b1-11.mp3", "audio/b10-06.mp3", "audio/b10-07.mp3",
  "audio/b11-05.mp3", "audio/b11-06.mp3", "audio/b12-06.mp3", "audio/b14-01.mp3",
  "audio/b16-06.mp3", "audio/b18-01.mp3", "audio/b18-08.mp3", "audio/b19-06.mp3",
  "audio/b19-09.mp3", "audio/b2-04.mp3", "audio/b2-08.mp3", "audio/b22-02.mp3",
  "audio/b23-03.mp3", "audio/b23-04.mp3", "audio/b24-01.mp3", "audio/b24-02.mp3",
  "audio/b24-03.mp3", "audio/b24-06.mp3", "audio/b24-08.mp3", "audio/b24-10.mp3",
  "audio/b24-12.mp3", "audio/b25-01.mp3", "audio/b25-03.mp3", "audio/b25-06.mp3",
  "audio/b25-10.mp3", "audio/b25-13.mp3", "audio/b26-02.mp3", "audio/b26-04.mp3",
  "audio/b26-05.mp3", "audio/b26-07.mp3", "audio/b26-09.mp3", "audio/b26-11.mp3",
  "audio/b26-12.mp3", "audio/b27-03.mp3", "audio/b27-08.mp3", "audio/b27-09.mp3",
  "audio/b27-10.mp3", "audio/b27-13.mp3", "audio/b28-11.mp3", "audio/b28-12.mp3",
  "audio/b28-13.mp3", "audio/b28-14.mp3", "audio/b29-05.mp3", "audio/b29-06.mp3",
  "audio/b29-10.mp3", "audio/b30-02.mp3", "audio/b30-03.mp3", "audio/b4-01.mp3",
  "audio/b4-02.mp3", "audio/b4-03.mp3", "audio/rx-01.mp3", "audio/rx-02.mp3",
  "audio/rx-04.mp3", "audio/rx-05.mp3", "audio/rx-08.mp3", "audio/rx-12.mp3",
  "audio/rx-13.mp3", "audio/rx-14.mp3", "audio/rx-15.mp3", "audio/rx-16.mp3",
  "audio/rx-bail-1.mp3", "audio/rx-bail-2.mp3", "audio/rx-bail-3.mp3", "print/asking-for-help-recall-A4.pdf",
  "print/asking-for-help-recall-Letter.pdf", "print/asking-for-help-study-A4.pdf", "print/asking-for-help-study-Letter.pdf", "print/at-the-konbini-recall-A4.pdf",
  "print/at-the-konbini-recall-Letter.pdf", "print/at-the-konbini-study-A4.pdf", "print/at-the-konbini-study-Letter.pdf", "print/making-plans-recall-A4.pdf",
  "print/making-plans-recall-Letter.pdf", "print/making-plans-study-A4.pdf", "print/making-plans-study-Letter.pdf", "print/ordering-dinner-recall-A4.pdf",
  "print/ordering-dinner-recall-Letter.pdf", "print/ordering-dinner-study-A4.pdf", "print/ordering-dinner-study-Letter.pdf"
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const reload = path => new Request(path, { cache: "reload" });
    await cache.addAll(SHELL.map(reload));
    // Bound concurrent downloads on mobile. A missed file can still load on demand.
    for (let i = 0; i < MEDIA.length; i += 6) {
      await Promise.allSettled(MEDIA.slice(i, i + 6).map(path => cache.addAll([reload(path)])));
    }
    await self.skipWaiting();
  })());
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

// Safari probes MP3s with a byte range. Returning the whole cached file for
// that probe can prevent playback offline. Only slice a complete local copy.
async function cachedResponse(request, hit) {
  const range = request.headers?.get("range");
  if (!range || hit.status !== 200 || !/\.(?:mp3|pdf)$/.test(new URL(request.url).pathname)) return hit;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
  if (!match || (!match[1] && !match[2])) return hit;
  const bytes = await hit.arrayBuffer();
  const size = bytes.byteLength;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (start > end || start >= size) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  return new Response(bytes.slice(start, end + 1), {
    status: 206,
    headers: {
      "Content-Type": hit.headers.get("content-type") || "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      "Content-Range": `bytes ${start}-${end}/${size}`,
    },
  });
}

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
        if (hit) return cachedResponse(e.request, hit);
        if (e.request.mode !== "navigate") return Response.error();
        return (await caches.match("index.html", { cacheName: CACHE })) || Response.error();
      })
  );
});
