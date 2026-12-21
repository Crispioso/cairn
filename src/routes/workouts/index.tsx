import { createFileRoute } from '@tanstack/react-router';
import { requireUser } from '../../core/auth/guards';
import { AttemptsScreen } from '../../modules/workouts/screens/AttemptsScreen';

export const Route = createFileRoute('/workouts/')({
  beforeLoad: requireUser,
  component: AttemptsScreen,
});
