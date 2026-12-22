import { createFileRoute, redirect } from '@tanstack/react-router';
import { requireUser } from '../core/auth/guards';

// Home is the workouts screen until there is a second module and a real home screen.
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    requireUser();
    throw redirect({ to: '/workouts' });
  },
});
