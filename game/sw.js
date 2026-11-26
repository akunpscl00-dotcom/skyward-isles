// Offline cache so the game opens from the phone's home screen with no connection.
const CACHE = 'skyward-isles-v1';
const FILES = [
    './',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './index.html',
    './manifest.webmanifest',
    './src/aircraft.js',
    './src/audio.js',
    './src/camera.js',
    './src/config.js',
    './src/flight.js',
    './src/game.js',
    './src/hud.js',
    './src/input.js',
    './src/main.js',
    './src/markers.js',
    './src/missions.js',
    './src/noise.js',
    './src/pilot.js',
    './src/shots.js',
    './src/sky.js',
    './src/terrain.js',
    './src/touch.js',
    './src/ui.js',
    './vendor/three.min.js',
];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  event.respondWith(caches.match(event.request).then((hit) => hit || fetch(event.request)));
});
