import type { SignalAlert } from '../types/analytics';

export type NotificationPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestPushPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const result = await Notification.requestPermission();
  return result;
}

export async function configureBackgroundMonitor(enabled: boolean, threshold: number): Promise<boolean> {
  if (
    typeof window !== 'undefined' &&
    window.location.protocol === 'file:'
  ) {
    return false;
  }
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return false;
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const worker = reg.active ?? navigator.serviceWorker.controller;
    if (worker) {
      worker.postMessage({
        type: 'CONFIGURE_BG_MONITOR',
        enabled,
        threshold,
      });
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function dispatchValuePushNotification(alert: SignalAlert): Promise<boolean> {
  const permission = getNotificationPermissionState();
  if (permission !== 'granted') {
    return false;
  }

  const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';

  // Prefer Service Worker notification so alerts trigger reliably in background
  if (!isFileProtocol && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const worker = reg.active ?? navigator.serviceWorker.controller;
      if (worker) {
        worker.postMessage({
          type: 'SHOW_VALUE_ALERT',
          payload: {
            matchId: alert.matchId,
            matchLabel: alert.matchLabel,
            marketLabel: alert.marketLabel,
            valueEdge: alert.valueEdge,
            bookmakerOdds: alert.bookmakerOdds,
            modelProbability: alert.modelProbability,
          },
        });
        return true;
      }
    } catch {
      // Fallback to direct Notification constructor below
    }
  }

  try {
    new Notification(`Value-сигнал +${alert.valueEdge.toFixed(1)}% · ${alert.marketLabel}`, {
      body: `${alert.matchLabel} — Коэф. ${alert.bookmakerOdds.toFixed(2)} (вероятность ${alert.modelProbability.toFixed(1)}%)`,
      ...(isFileProtocol ? {} : { icon: '/pwa-192x192.png' }),
      tag: `pq-signal-${alert.matchId}-${alert.marketLabel}`,
    });
    return true;
  } catch {
    return false;
  }
}
