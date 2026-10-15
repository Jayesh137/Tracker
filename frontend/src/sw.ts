/// <reference lib="webworker" />
declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Parameters<typeof precacheAndRoute>[0] };

import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { NetworkFirst, NetworkOnly } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

self.skipWaiting();
clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Our backend API - always fetch fresh, no caching
registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

registerRoute(
  /^https:\/\/api\.hyperliquid\.xyz\/.*/i,
  new NetworkFirst({
    cacheName: 'hyperliquid-api-cache',
    plugins: [new ExpirationPlugin({ maxEntries: 50, maxAgeSeconds: 60 })]
  })
);

// SPA navigation fallback
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }));

// Display incoming push notifications (required on iOS — every push must
// show a notification or Safari revokes the subscription).
// Payload shape comes from backend/src/notifications/push.ts.
self.addEventListener('push', (event) => {
  let payload: { title?: string; body?: string; icon?: string; badge?: string; url?: string } = {};
  try {
    payload = event.data?.json() ?? {};
  } catch {
    payload = { body: event.data?.text() };
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Tracker', {
      body: payload.body || '',
      icon: payload.icon || '/icons/icon-192.png',
      badge: payload.badge || '/icons/icon-192.png',
      data: { url: payload.url || '/' }
    })
  );
});

// Tapping a trade alert opens the PWA on that alert's wallet: an open app is
// told to switch wallet (keeps its state), otherwise it launches at the link
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | null)?.url || '/';
  const address = new URL(url, self.location.origin).searchParams.get('wallet');
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if ('focus' in client) {
          if (address) client.postMessage({ type: 'open-wallet', address });
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    })()
  );
});
