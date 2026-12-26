// Offline cache so the booth keeps running if the venue Wi-Fi drops.
// Bump VERSION whenever a cached file changes.
const VERSION = "earshot-v2";
const FILES = [
  "./", "index.html", "leaderboard.html", "manifest.webmanifest", "icon.svg",
  "css/earshot.css", "css/leaderboard.css", "fonts/BigShouldersDisplay-latin.woff2",
  "js/app.js", "js/leaderboard-page.js", "js/angles.js", "js/schedule.js", "js/scoring.js",
  "js/board.js", "js/session.js", "js/audio.js", "js/ui/ring.js",
];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
