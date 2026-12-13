import { describe, expect, test } from 'bun:test';
import {
  ExampleUiSetDef,
  OWNER,
  TaskAssignedNotificationDef,
  TaskCardScreenDef,
  TasksSectionPlugDef,
  TodoUiModuleDef,
} from 'dmg-ui/example';
import { UcCalls } from '../src/runtime/uc-calls';
import { ForeignCodes } from './foreign-codes';
import { requestTrace, StubUcPort } from './ui-runtime.fixture';

// Реестр кода чужого модуля в тестовом наборе (D-UI-172): полнота UI-06
// выполнена, загрузка любого экрана или уведомления — бросок с именем модуля,
// вклад — без дела.

describe('ForeignCodes', () => {
  const codes = ForeignCodes.of(TodoUiModuleDef);

  test('реестр собран: полнота UI-06 по экранам, уведомлениям и вкладам модуля выполнена', () => {
    expect(codes.module).toBe(TodoUiModuleDef);
  });

  test('загрузка экрана — бросок с именем модуля', async () => {
    await expect(codes.screen(TaskCardScreenDef)).rejects.toThrow(
      'ForeignCodes: код модуля todo в этом наборе не нужен',
    );
  });

  test('загрузка уведомления — тот же бросок', async () => {
    await expect(
      codes.notification(TaskAssignedNotificationDef),
    ).rejects.toThrow('ForeignCodes: код модуля todo в этом наборе не нужен');
  });

  test('вклад чужого модуля — без дела: показа нет', async () => {
    const unit = await codes.plug(TasksSectionPlugDef);

    expect(
      await unit.show(
        { userId: OWNER },
        {
          calls: new UcCalls(ExampleUiSetDef),
          ucs: new StubUcPort(),
          trace: requestTrace('r-foreign'),
        },
        { locale: 'ru-RU', timeZone: 'Asia/Oral' },
      ),
    ).toBeUndefined();
  });
});
