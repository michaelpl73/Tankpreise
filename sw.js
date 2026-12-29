// Online die aktuelle Fassung, offline die zwischengespeicherte. Preise werden nie zwischengespeichert.
importScripts("version.js");
const C = "tankpreise-" + VERSION;
const FILES = ["./", "app.js", "version.js", "leaflet.min.js", "leaflet.css", "manifest.webmanifest", "icon-192.png", "barlow-latin-400-normal.woff2", "barlow-latin-600-normal.woff2", "barlow-semi-condensed-latin-600-normal.woff2"];
self.addEventListener("install", e => e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("tankpreise-") && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((e.request.mode === "navigate" ? fetch(e.request.url, { cache: "no-cache" }) : fetch(e.request, { cache: "no-cache" })).catch(() => caches.open(C).then(c => c.match(e.request.mode === "navigate" ? "./" : e.request)).then(r => r || Response.error())));
});
