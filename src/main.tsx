import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { db, vfs } from './core/db/powersync';
import { registerServiceWorker } from './core/pwa/register';
import { routeTree } from './routeTree.gen';
import './styles.css';

const router = createRouter({ routeTree });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

// Test builds only (`vite build --mode test`): lets e2e tests read the database and sync
// status directly. Production bundles drop this branch entirely.
if (import.meta.env.MODE === 'test') {
  (window as unknown as Record<string, unknown>).__daybook = { db, vfs, appVersion: APP_VERSION };
}

registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
