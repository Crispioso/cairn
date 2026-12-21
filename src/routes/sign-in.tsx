import { createFileRoute, redirect } from '@tanstack/react-router';
import { getCurrentUser } from '../core/auth/authStore';
import { SignIn } from '../core/ui/SignIn';

export const Route = createFileRoute('/sign-in')({
  beforeLoad: () => {
    if (getCurrentUser()) throw redirect({ to: '/' });
  },
  component: SignIn,
});
