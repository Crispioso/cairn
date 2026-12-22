// TEMPLATE. Copy this folder to `src/modules/<id>/`, then rename and edit. Nothing here is
// built into the app: this folder is not listed in `src/core/modules.ts`.
//
// Rules (lint enforces the imports):
//   * A module may import from `src/core/` and from itself, never from another module.
//   * Only `src/core/modules.ts` may import a module from the core.
import type { ModuleDefinition } from '../../core/module';
import { tables } from './schema';

export const templateModule: ModuleDefinition = {
  // Lower case, equals the folder name and the module flag in the access tables.
  id: 'template',
  name: 'Template',
  // A placeholder until the design kit has icons.
  icon: '▫️',
  // The route lives in `src/routes/<id>/index.tsx` and imports a screen from `screens/`.
  nav: { label: 'Template', path: '/template' },
  // The module flag that must be on in a space for this module to show and sync (brief 03).
  requiredFlag: 'template',
  // Every table starts with this, then an underscore: `template_item`. Usually the singular of id.
  tablePrefix: 'template',
  tables,
};
