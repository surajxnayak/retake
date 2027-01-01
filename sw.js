/*
 * Keeps a copy of Retake's own files, so an installed or already visited Retake opens without internet.
 * It only ever answers for Retake's own files, and it sends nothing anywhere.
 */
'use strict';
const FILES = [
  './', 'css/app.css', 'icon.svg', 'manifest.webmanifest', 'icons/192.png', 'icons/512.png', 'icons/512-maskable.png',
  'js/app.js', 'js/captions.js', 'js/script.js', 'js/scroll.js', 'js/store.js', 'js/templates.js', 'js/video.js',
  'vendor/mediabunny/mediabunny.min.js',
  ...['latin-400', 'latin-700', 'latin-ext-400', 'latin-ext-700'].map(cut => `vendor/fonts/atkinson-hyperlegible-next-${cut}-normal.woff2`)
];

self.addEventListener('install', event => event.waitUntil(caches.open('retake').then(cache => cache.addAll(FILES))));

// The newest file when there is internet, and the kept copy when there is not.
// ponytail: on a very slow connection this waits for the network. Answer from the copy first if people notice.
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open('retake');
    try {
      const fresh = await fetch(request);
      if (fresh.ok) event.waitUntil(cache.put(request, fresh.clone()));
      return fresh;
    } catch (error) {
      const kept = await cache.match(request, { ignoreSearch: true });
      if (kept) return kept;
      throw error;
    }
  })());
});
