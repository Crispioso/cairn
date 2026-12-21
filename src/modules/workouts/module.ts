import type { ModuleDefinition } from '../../core/module';
import { tables } from './schema';

export const workoutsModule: ModuleDefinition = {
  id: 'workouts',
  name: 'Workouts',
  icon: '🏋️',
  nav: { label: 'Workouts', path: '/workouts' },
  requiredFlag: 'workouts',
  tablePrefix: 'workout',
  tables,
};
