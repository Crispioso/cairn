import { Workbox } from 'workbox-window';

type Listener = (waiting: boolean) => void;
let waiting = false;
const listeners = new Set<Listener>();
let workbox: Workbox | undefined;

export function onUpdateWaiting(listener: Listener): () => void {
  listeners.add(listener);
  listener(waiting);
  return () => listeners.delete(listener);
}

function setWaiting(value: boolean) {
  waiting = value;
  listeners.forEach((l) => l(value));
}

/** Register the service worker. Production builds only: dev has no precache list. */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  workbox = new Workbox('/sw.js', { type: 'classic' });
  workbox.addEventListener('waiting', () => setWaiting(true));
  void workbox.register().then((registration) => {
    // Installed PWAs stay open for days: check for a new version when we come back.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void registration?.update();
    });
  });
}

/** The user tapped "Reload": activate the waiting worker, then reload once it takes over. */
export function applyUpdate() {
  if (!workbox) return;
  workbox.addEventListener('controlling', () => window.location.reload());
  workbox.messageSkipWaiting();
}
