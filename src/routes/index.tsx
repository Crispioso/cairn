import { createFileRoute, redirect } from '@tanstack/react-router';
import { getCurrentUser } from '../core/auth/authStore';
import { AttemptsScreen } from '../modules/attempts/AttemptsScreen';

export const Route = createFileRoute('/')({
  // Decide "signed in" from the stored session, never from the network.
  beforeLoad: () => {
    if (!getCurrentUser()) throw redirect({ to: '/sign-in' });
  },
  component: AttemptsScreen,
});
