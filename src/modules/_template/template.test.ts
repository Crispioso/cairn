import { describe, expect, it } from 'vitest';
import { templateModule } from './module';

// Put tests next to the code they cover (`data/`, `screens/`). This one keeps the template
// honest: copy it and it should still pass once you rename things.
describe('template module', () => {
  it('prefixes every table with its tablePrefix', () => {
    for (const name of Object.keys(templateModule.tables)) {
      expect(name.startsWith(`${templateModule.tablePrefix}_`)).toBe(true);
    }
  });
});
