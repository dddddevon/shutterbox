/*
 * TwinLift service worker: makes the app installable and usable offline.
 *
 * PRIVACY RULE: never cache /api/*. Those responses are your private data; a cached copy
 * could be shown to the next person who uses this browser profile after you sign out.
 *
 * Strategy:
 *  - App shell (HTML) : network first, fall back to cached "/" when offline.
 *  - Static assets     : cache first (filenames from Vite contain a content hash, so they never go stale).
 *  - /wasm, /models    : cache first (large; lets form check work offline after the first visit).
 */
const VERSION = "twinlift-v1";
const SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return; // never touch private data

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => caches.match("/").then((r) => r || new Response("Offline", { status: 503 }))),
    );
    return;
  }

  const cacheable = url.pathname.startsWith("/assets/") || url.pathname.startsWith("/wasm/") ||
    url.pathname.startsWith("/models/") || SHELL.includes(url.pathname);
  if (!cacheable) return;

  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(req, copy));
      }
      return res;
    })),
  );
});
