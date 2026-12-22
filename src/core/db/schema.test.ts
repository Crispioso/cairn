import { column, Table } from '@powersync/web';
import { describe, expect, it } from 'vitest';
import type { ModuleDefinition } from '../module';
import { buildSchema } from './schema';

const table = () => new Table({ name: column.text });
const mod = (over: Partial<ModuleDefinition>): ModuleDefinition => ({
  id: 'things',
  name: 'Things',
  icon: '*',
  nav: { label: 'Things', path: '/things' },
  requiredFlag: 'things',
  tablePrefix: 'thing',
  tables: { thing_item: table() },
  ...over,
});

describe('buildSchema', () => {
  it('merges the tables of every module', () => {
    const schema = buildSchema(
      [mod({}), mod({ id: 'b', tablePrefix: 'b', tables: { b_x: table() } })],
      {},
    );
    expect(schema.tables.map((t) => t.name).sort()).toEqual(['b_x', 'thing_item']);
  });
  it('includes the core space tables by default', () => {
    const names = buildSchema([mod({})]).tables.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['space', 'space_member', 'space_module']));
  });
  it('rejects a table without the module prefix', () => {
    expect(() => buildSchema([mod({ tables: { item: table() } })])).toThrow(/thing_/);
  });
  it('rejects a duplicate table name', () => {
    expect(() => buildSchema([mod({}), mod({ id: 'other' })])).toThrow(/twice/);
  });
});
