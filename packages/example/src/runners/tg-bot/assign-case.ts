import { testUuid } from 'dmg-core/testing';
import { TaskPolicy } from 'dmg-core/testing/example';
import type { ChatCase, ChatStep } from 'dmg-ui/tg-bot/testing';
import {
  TaskAssignedNotificationDef,
  TaskCompletedNotificationDef,
} from '../../platform/ui';

/**
 * Именованный шаг (D-UI-210): Анна поручает открытую карточку человеку `to`
 * — ему уведомление с «Выполнить». Значения — литералы при сборке кейса.
 */
const assign = (to: string): ChatStep[] => [
  { who: 'anna', press: 'Назначить' },
  {
    who: 'anna',
    say: testUuid(to),
    to,
    expect: TaskAssignedNotificationDef.label,
    expectBtn: 'Выполнить',
  },
];

/**
 * Учебный кейс (D-UI-210): Анна создаёт «Хлеб», берёт ссылку на карточку и
 * поручает Борису; Борис жмёт «Выполнить» — отказ политики (выполняет только
 * владелец), «Назначенные мне» — «Хлеб»; Анна выполняет — Борису «Поручение
 * выполнено»; через двое суток задание убирает выполненную задачу из списка.
 * Идёт в мире (`world.walk`, сквозной тест и предпрогон `runner-walk.ts`).
 */
export const assignCase: ChatCase = {
  title: 'Поручение задачи',
  version: 1,
  steps: [
    { who: 'anna', say: '/start', expectBtn: 'Создать задачу' },
    { who: 'anna', say: 'Хлеб', expectBtn: 'Хлеб' },
    { who: 'anna', press: 'Хлеб', expect: 'Хлеб', expectBtn: 'Назначить' },
    // Имя бота — от среды (мир, живой тестовый бот): ожидание его не держит.
    { who: 'anna', say: '/link', expect: ['Ссылка на этот экран', '?start='] },
    ...assign('boris'),
    {
      who: 'boris',
      pressIn: ['Хлеб', 'Выполнить'],
      toast: TaskPolicy.rules.canManage.denyMessage,
    },
    { who: 'boris', pressIn: ['Хлеб', 'Назначенные мне'], expect: 'Хлеб' },
    { who: 'anna', say: '/start', expectBtn: '✅ Выполнить' },
    {
      who: 'anna',
      press: '✅ Выполнить',
      to: 'boris',
      expect: TaskCompletedNotificationDef.label,
    },
    { clock: '+2d' },
    { who: 'anna', say: '/start', expectBtn: 'Создать задачу', absent: 'Хлеб' },
  ],
};
