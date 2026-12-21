/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope;

// vite-plugin-pwa replaces this with the build's precache list: every hashed JS/CSS/HTML/
// wasm/image file, including PowerSync's wasm and worker chunks.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Deep links such as /workouts/push open the app shell offline.
// Supabase and PowerSync traffic is deliberately NOT cached here: PowerSync owns its
// offline state in SQLite, and caching its requests would only cause confusion.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

// "prompt" update flow: the page asks the waiting worker to take over when the user taps Reload.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});

// M4: `push` and `notificationclick` handlers go here.
