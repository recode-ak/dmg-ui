import { describe, expect, test } from 'bun:test';
import {
  TaskAssignedNotificationDef,
  TaskCardScreenDef,
  TodoUiModuleDef,
} from 'dmg-ui/example';
import { ForeignCodes } from './foreign-codes';

// Реестр кода чужого модуля в тестовом наборе (D-UI-172): полнота UI-06
// выполнена, загрузка любого экрана или уведомления — бросок с именем модуля.

describe('ForeignCodes', () => {
  const codes = ForeignCodes.of(TodoUiModuleDef);

  test('реестр собран: полнота UI-06 по экранам и уведомлениям модуля выполнена', () => {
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
});
