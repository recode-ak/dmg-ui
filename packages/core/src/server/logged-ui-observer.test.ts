import { describe, expect, test } from 'bun:test';
import { MemoryLogger } from 'dmg-core/testing';
import type { UiRecord } from '../runtime/ui-observer.types';
import { LoggedUiObserver } from './logged-ui-observer';

const trace: UiRecord['trace'] = {
  cause: { kind: 'request', requestId: 'r-1' },
  correlationId: 'c-1',
};

describe('LoggedUiObserver', () => {
  test('дефект кода — logger.error с текстом записи, узлом, экземпляром и следом', () => {
    const logger = new MemoryLogger();

    new LoggedUiObserver(logger).record({
      kind: 'defect',
      node: 'tasks/taskCard',
      trace,
      instance: 'i-1',
      text: 'код экрана бросил на load: Error',
    });

    expect(logger.records).toEqual([
      {
        level: 'error',
        source: 'dmg-ui',
        message: 'код экрана бросил на load: Error',
        meta: {
          kind: 'defect',
          node: 'tasks/taskCard',
          instance: 'i-1',
          trace,
        },
      },
    ]);
  });

  test('прочие записи — не в лог', () => {
    const logger = new MemoryLogger();

    const observer = new LoggedUiObserver(logger);

    observer.record({
      kind: 'opened',
      node: 'tasks/taskCard',
      trace,
      revision: 1,
    });
    observer.record({
      kind: 'refused',
      node: 'tasks/taskCard',
      trace,
      code: 'TASK_NOT_FOUND',
      caught: true,
    });

    expect(logger.records).toEqual([]);
  });
});
