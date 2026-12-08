import { describe, expect, test } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import type { Refusal } from './outcome.types';
import { RefusalText } from './refusal-text';

const text = new RefusalText([]);

/** Отказ по `REQUEST_CONFLICT` с причиной `reason`. */
type Reason = 'input' | 'in_progress' | 'executed';

const conflict = (reason: Reason): Refusal =>
  text.of(CoreErrors.REQUEST_CONFLICT.make({ requestId: 'r-1', reason }));

describe('RefusalText.of — причина REQUEST_CONFLICT', () => {
  test.each(['input', 'in_progress', 'executed'])(
    'причина %s доходит до отказа',
    (reason) => {
      expect(conflict(reason).reason).toBe(reason);
    },
  );

  test('другой код — причины нет', () => {
    expect(
      text.of(
        CoreErrors.VERSION_CONFLICT.make({ aggregate: 'task', uuid: 'u-1' }),
      ).reason,
    ).toBeUndefined();
  });
});

describe('RefusalText.spent — запрос уже исполнен', () => {
  test.each<Reason>(['input', 'executed'])(
    'REQUEST_CONFLICT с причиной %s — да',
    (reason) => {
      expect(RefusalText.spent(conflict(reason))).toBe(true);
    },
  );

  test('REQUEST_CONFLICT in_progress — нет, запрос ещё идёт', () => {
    expect(RefusalText.spent(conflict('in_progress'))).toBe(false);
  });

  test('REQUEST_CONFLICT без причины — нет', () => {
    const { reason: _reason, ...bare } = conflict('executed');

    expect(RefusalText.spent(bare)).toBe(false);
  });

  test('другой код с reason input — нет', () => {
    const other: Refusal = {
      code: CoreErrors.VERSION_CONFLICT.code,
      text: 'Данные изменились',
      caught: false,
      reason: 'input',
    };

    expect(RefusalText.spent(other)).toBe(false);
  });

  test('отказ без причины (SERVER_INTERNAL) — нет', () => {
    expect(RefusalText.spent(text.defect())).toBe(false);
  });
});
