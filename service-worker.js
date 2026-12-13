const CACHE_NAME = 'idle-energy-empire-v2.2.0';
const urlsToCache = [
  '/',
  '/index.html',
  '/css/variables.css',
  '/css/main.css',
  '/css/mobile.css',
  '/css/components/buttons.css',
  '/css/components/cards.css',
  '/css/components/tabs.css',
  '/css/components/modals.css',
  '/css/components/notifications.css',
  '/css/components/tooltips.css',
  '/css/components/tutorial.css',
  '/css/components/upgrade-queue.css',
  '/css/components/arena.css',
  '/css/components/puzzle.css',
  '/css/components/shop.css',
  '/css/components/guardians.css',
  '/css/components/mini-games-cards.css',
  '/css/games/daily-spin.css',
  '/css/games/game-2048.css',
  '/dist/bundle.js'
];

// Install event - cache resources
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(urlsToCache))
  );
  self.skipWaiting();
});

// Activate event - cleanup old caches
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            return caches.delete(cacheName);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch event - serve from cache, fallback to network, offline fallback for navigations
self.addEventListener('fetch', (event) => {
  // Navigation requests: network-first, fallback to cached index.html (offline)
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          // Update cache with fresh copy
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request)
      .then((response) => {
        // Cache hit - return response
        if (response) {
          return response;
        }
        return fetch(event.request).catch(() => {
          // Offline fallback for other requests: try cached index.html
          return caches.match('/index.html');
        });
      })
  );
});
