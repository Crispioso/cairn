import { redirect } from '@tanstack/react-router';
import { getCurrentUser } from './authStore';

/**
 * Route guard for signed-in screens. Decides from the stored session, never the network, so
 * it works offline. Use it as `beforeLoad: requireUser` in a route file.
 */
export function requireUser(): void {
  if (!getCurrentUser()) throw redirect({ to: '/sign-in' });
}
