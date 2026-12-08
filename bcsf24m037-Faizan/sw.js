/**
 * Smile Capture — Offline Service Worker
 *
 * Uses Network-First for HTML/CSS/JS so updates load immediately on refresh,
 * and Cache-First for large static OpenCV.js / Haar Cascade model files.
 */

const CACHE_NAME = 'smile-capture-v19';

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './cascades.js',
  './detection.js',
  './detection-worker.js',
  './fer-worker.js',
  './capture.js',
  './manifest.json',
  './favicon.ico',
  './icons/favicon-32.png',
  './icons/favicon-64.png',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './models/opencv.js',
  './models/haarcascade_frontalface_default.xml',
  './models/haarcascade_smile.xml',
  './models/face_detection_yunet_2023mar.onnx',
  './models/facial_expression_recognition_mobilefacenet_2022july.onnx',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((staleKey) => caches.delete(staleKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  // Keep large model binaries cache-first; always prefer fresh network for app shell/scripts
  const isModelAsset = requestUrl.pathname.includes('/models/');

  if (isModelAsset) {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(event.request).then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
            const clone = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return networkResponse;
        });
      })
    );
    return;
  }

  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request))
  );
});
