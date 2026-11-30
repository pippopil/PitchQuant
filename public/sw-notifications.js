// Service Worker extension for background Value Edge monitoring & Push Notifications

let bgMonitorEnabled = false;
let bgThreshold = 4.5;
let bgTimer = null;

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SHOW_VALUE_ALERT' && data.payload) {
    const { matchLabel, marketLabel, valueEdge, bookmakerOdds, modelProbability, matchId } = data.payload;
    if (self.Notification && self.Notification.permission === 'granted') {
      self.registration.showNotification(`Value-сигнал +${Number(valueEdge).toFixed(1)}% · ${marketLabel}`, {
        body: `${matchLabel} — Коэф. ${Number(bookmakerOdds).toFixed(2)} (модель ${Number(modelProbability).toFixed(1)}%)`,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: `pq-signal-${matchId}-${marketLabel}`,
        renotify: true,
        data: { matchId },
      });
    }
  }

  if (data.type === 'CONFIGURE_BG_MONITOR') {
    bgMonitorEnabled = Boolean(data.enabled);
    if (typeof data.threshold === 'number') {
      bgThreshold = data.threshold;
    }

    if (bgTimer) {
      clearInterval(bgTimer);
      bgTimer = null;
    }

    if (bgMonitorEnabled) {
      bgTimer = setInterval(async () => {
        const allClients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
        for (const client of allClients) {
          client.postMessage({
            type: 'BG_HEARTBEAT_CHECK',
            threshold: bgThreshold,
            timestamp: Date.now(),
          });
        }
      }, 25000);
    }
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const matchId = event.notification?.data?.matchId;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if (matchId) {
            client.postMessage({ type: 'OPEN_MATCH_FROM_NOTIFICATION', matchId });
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(matchId ? `/?match=${encodeURIComponent(matchId)}` : '/');
      }
    })
  );
});
