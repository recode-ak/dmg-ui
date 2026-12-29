import { describe, expect, test } from 'bun:test';
import { CoreErrors } from 'dmg-core';
import { TaskErrors } from 'dmg-core/testing/example';
import type { Refusal } from './outcome.types';
import { RefusalText } from './refusal-text';

const text = new RefusalText([]);

type Reason = 'input' | 'in_progress' | 'executed';

/** Отказ по `REQUEST_CONFLICT` с причиной `reason`. */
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
});

describe('RefusalText.mayHaveRun — дело могло исполниться', () => {
  test.each<Reason>(['input', 'in_progress', 'executed'])(
    'REQUEST_CONFLICT с причиной %s — да',
    (reason) => {
      expect(RefusalText.mayHaveRun(conflict(reason))).toBe(true);
    },
  );

  test.each([
    [
      'SERVICE_UNAVAILABLE',
      CoreErrors.SERVICE_UNAVAILABLE.make({ service: 'tasks' }),
    ],
    ['SERVER_INTERNAL', CoreErrors.SERVER_INTERNAL.make()],
  ])('%s — да', (_code, error) => {
    expect(RefusalText.mayHaveRun(text.of(error))).toBe(true);
  });

  test.each([
    [
      'ACCESS_DENIED',
      CoreErrors.ACCESS_DENIED.make({ rule: 'isOwner', denyMessage: 'Нет' }),
    ],
    [
      'SERVICE_REFUSED',
      CoreErrors.SERVICE_REFUSED.make({ service: 'tasks', code: 'X' }),
    ],
    ['OUTPUT_VALIDATION', CoreErrors.OUTPUT_VALIDATION.make({ issues: [] })],
    [
      'VERSION_CONFLICT',
      CoreErrors.VERSION_CONFLICT.make({ aggregate: 'task', uuid: 'u-1' }),
    ],
    ['доменный отказ', TaskErrors.ARCHIVED.make()],
  ])('%s — нет', (_code, error) => {
    expect(RefusalText.mayHaveRun(text.of(error))).toBe(false);
  });
});

describe('RefusalText — отказ на форме (D-UI-235)', () => {
  const form = new RefusalText(
    [TaskErrors.ARCHIVED, TaskErrors.ALREADY_DONE],
    {},
    new Set([TaskErrors.ARCHIVED.code]),
  );

  test('код на форме: свой ответ экрана есть, поля нет', () => {
    const refusal = form.of(TaskErrors.ARCHIVED.make(), ['title']);

    expect(refusal.caught).toBe(true);
    expect(refusal).not.toHaveProperty('field');
    expect(form.keepsForm(refusal.code)).toBe(true);
  });

  test('прочий код из catches и код вне catches — не на форме', () => {
    expect(form.keepsForm(TaskErrors.ALREADY_DONE.code)).toBe(false);
    expect(form.keepsForm(CoreErrors.UNAUTHORIZED.code)).toBe(false);
  });
});
