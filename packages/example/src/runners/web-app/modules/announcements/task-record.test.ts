import { describe, expect, test } from 'bun:test';
import type { CreateTaskUcDef } from 'dmg-core/testing/example';
import type { PageCallOutcome } from 'dmg-ui/web-ui';

import { recordTask } from './task-record';

// Что делать с полем по исходу записи и каким ключом повторять.

type Outcome = PageCallOutcome<typeof CreateTaskUcDef>;

const client = (outcome: Outcome) => {
  const calls: unknown[] = [];
  return {
    calls,
    call: async (_uc: unknown, input: unknown, meta?: unknown) => {
      calls.push([input, meta]);
      return outcome as never;
    },
  };
};

const refused = (reason?: string): Outcome => ({
  kind: 'refused',
  refusal: {
    code: 'X',
    text: 'Отказ домена',
    caught: false,
    ...(reason === undefined ? {} : { reason }),
  },
});

const PENDING = { text: 'Сбор', requestId: 'r-1' };

describe('recordTask', () => {
  test('done — поле чистить, ключ забыт', async () => {
    const made = client({ kind: 'done', value: { taskId: 'a' } });

    expect(await recordTask(made, 'Сбор', undefined)).toEqual({
      done: true,
    });
    expect(made.calls).toEqual([[{ title: 'Сбор' }, undefined]]);
  });

  test('refused — текст отказа, ключ забыт', async () => {
    expect(await recordTask(client(refused()), 'Сбор', PENDING)).toEqual({
      done: false,
      note: 'Отказ домена',
    });
  });

  test('refused «запрос ещё идёт» — ключ остаётся', async () => {
    expect(
      await recordTask(client(refused('in_progress')), 'Сбор', PENDING),
    ).toEqual({ done: false, note: 'Отказ домена', pending: PENDING });
  });

  test('unsent — «Нет связи», прежний ключ остаётся', async () => {
    expect(
      await recordTask(client({ kind: 'unsent' }), 'Сбор', PENDING),
    ).toEqual({
      done: false,
      note: 'Нет связи, не отправлено',
      pending: PENDING,
    });
  });

  test('unknown — ключ запоминается', async () => {
    const made = client({ kind: 'unknown', requestId: 'r-1' });

    expect(await recordTask(made, 'Сбор', undefined)).toEqual({
      done: false,
      note: 'Не знаем, записано ли',
      pending: PENDING,
    });
  });

  test('повтор того же текста идёт с тем же ключом, другого — без него', async () => {
    const made = client({ kind: 'unsent' });

    await recordTask(made, 'Сбор', PENDING);
    await recordTask(made, 'Другое', PENDING);

    expect(made.calls).toEqual([
      [{ title: 'Сбор' }, { requestId: 'r-1' }],
      [{ title: 'Другое' }, undefined],
    ]);
  });
});
