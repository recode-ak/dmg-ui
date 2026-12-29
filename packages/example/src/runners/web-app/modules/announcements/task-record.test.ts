import { describe, expect, test } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import type { CreateTaskUcDef } from 'dmg-core/testing/example';
import type { PageCallOutcome } from 'dmg-ui/web-ui';

import { recordTask, taskSending } from './task-record';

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

const refused: Outcome = {
  kind: 'refused',
  requestId: 'r-1',
  refusal: { code: 'X', text: 'Отказ домена', caught: false },
};

const PENDING = { text: 'Сбор', requestId: 'r-1' };
const EARLIER = { text: 'Другое', requestId: 'r-0' };

describe('taskSending', () => {
  test('тот же текст — прежний ключ, другой и первый — новый', () => {
    const fresh = () => 'r-9';

    expect(taskSending('Сбор', PENDING, fresh)).toEqual(PENDING);
    expect(taskSending('Другое', PENDING, fresh)).toEqual({
      text: 'Другое',
      requestId: 'r-9',
    });
    expect(taskSending('Сбор', undefined, fresh)).toEqual({
      text: 'Сбор',
      requestId: 'r-9',
    });
  });
});

describe('recordTask', () => {
  test('вызов — с ключом отправки; done — поле чистить, ключ забыт', async () => {
    const made = client({ kind: 'done', value: { taskId: 'a' } });

    expect(await recordTask(made, PENDING, EARLIER)).toEqual({ done: true });
    expect(made.calls).toEqual([[{ title: 'Сбор' }, { requestId: 'r-1' }]]);
  });

  test('refused — текст отказа, ключ отправки остаётся', async () => {
    expect(await recordTask(client(refused), PENDING, undefined)).toEqual({
      done: false,
      note: 'Отказ домена',
      pending: PENDING,
    });
  });

  test.each(['input', 'executed'])(
    'REQUEST_CONFLICT %s — ключ забыт: следующая отправка с новым',
    async (reason) => {
      const spent: Outcome = {
        kind: 'refused',
        requestId: 'r-1',
        refusal: {
          code: CoreErrors.REQUEST_CONFLICT.code,
          reason,
          text: 'Ключ занят',
          caught: false,
        },
      };

      expect(await recordTask(client(spent), PENDING, PENDING)).toEqual({
        done: false,
        note: 'Ключ занят',
      });
    },
  );

  test('REQUEST_CONFLICT in_progress — ключ остаётся: первая команда ещё идёт', async () => {
    const running: Outcome = {
      kind: 'refused',
      requestId: 'r-1',
      refusal: {
        code: CoreErrors.REQUEST_CONFLICT.code,
        reason: 'in_progress',
        text: 'Ещё идёт',
        caught: false,
      },
    };

    expect(await recordTask(client(running), PENDING, undefined)).toEqual({
      done: false,
      note: 'Ещё идёт',
      pending: PENDING,
    });
  });

  test('unsent — «Нет связи», остаётся то, что было до нажатия', async () => {
    const made = client({ kind: 'unsent' });
    const note = 'Нет связи, не отправлено';

    expect(await recordTask(made, PENDING, EARLIER)).toEqual({
      done: false,
      note,
      pending: EARLIER,
    });
    expect(await recordTask(made, PENDING, undefined)).toEqual({
      done: false,
      note,
    });
  });

  test('unknown — ключ остаётся', async () => {
    const made = client({ kind: 'unknown', requestId: 'r-1' });

    expect(await recordTask(made, PENDING, undefined)).toEqual({
      done: false,
      note: 'Не знаем, записано ли',
      pending: PENDING,
    });
  });
});
