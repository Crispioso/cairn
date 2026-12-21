import { workoutsModule } from '../modules/workouts/module';
import type { ModuleDefinition } from './module';

/**
 * The single list of enabled modules, and the only file in `core/` allowed to import from
 * `modules/` (lint enforces it). To enable a module, add it here. To disable one, remove it.
 */
export const modules: readonly ModuleDefinition[] = [workoutsModule];
