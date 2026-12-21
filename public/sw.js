// Minimal service worker for PWA installability (Chrome requires a fetch handler).

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  // Les pages doivent toujours arriver fraîches du réseau : sans cela, l'iPhone
  // garde l'ancienne page en mémoire et continue d'afficher une version périmée.
  if (req.mode === "navigate") {
    event.respondWith(fetch(req, { cache: "reload" }));
    return;
  }
  event.respondWith(fetch(req));
});
