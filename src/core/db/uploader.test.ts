import { UpdateType } from '@powersync/web';
import { describe, expect, it } from 'vitest';
import { isFatalUploadError, toUploadRequest } from './uploader';

describe('toUploadRequest', () => {
  it('turns a PUT into an insert carrying the id and all columns', () => {
    expect(
      toUploadRequest({
        op: UpdateType.PUT,
        table: 'workout_attempt',
        id: 'abc',
        opData: { exercise: 'Row', reps: 8 },
      }),
    ).toEqual({
      kind: 'insert',
      table: 'workout_attempt',
      row: { exercise: 'Row', reps: 8, id: 'abc' },
    });
  });

  it('sends only the changed columns for a PATCH', () => {
    expect(
      toUploadRequest({
        op: UpdateType.PATCH,
        table: 'workout_attempt',
        id: 'abc',
        opData: { deleted_at: '2026-12-21T10:00:00Z' },
      }),
    ).toEqual({
      kind: 'update',
      table: 'workout_attempt',
      id: 'abc',
      changes: { deleted_at: '2026-12-21T10:00:00Z' },
    });
  });

  it('never puts the id or undefined values in a PATCH body', () => {
    const req = toUploadRequest({
      op: UpdateType.PATCH,
      table: 't',
      id: 'abc',
      opData: { id: 'abc', a: undefined, b: null } as never,
    });
    expect(req).toMatchObject({ kind: 'update', changes: { b: null } });
    expect((req as { changes: object }).changes).not.toHaveProperty('id');
    expect((req as { changes: object }).changes).not.toHaveProperty('a');
  });

  it('maps DELETE', () => {
    expect(
      toUploadRequest({ op: UpdateType.DELETE, table: 't', id: 'x', opData: undefined }),
    ).toEqual({ kind: 'delete', table: 't', id: 'x' });
  });
});

describe('isFatalUploadError', () => {
  it('treats data, constraint and RLS errors as fatal', () => {
    for (const code of ['22P02', '23505', '23502', '42501'])
      expect(isFatalUploadError(code)).toBe(true);
  });
  it('retries everything else, including network errors without a code', () => {
    for (const code of ['PGRST301', '57014', undefined, null, 500]) {
      expect(isFatalUploadError(code)).toBe(false);
    }
  });
});
